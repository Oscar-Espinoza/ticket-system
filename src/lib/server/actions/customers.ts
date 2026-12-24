// Customer + customer-request mutations. Every action authorizes with
// authorizeProjectAction first and scopes each write by (id, projectId), so ids
// from another project match nothing. Referenced tickets, customers and owners
// are validated against the project before anything is written.

import { and, arrayOverlaps, eq, ne } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';

import { db } from '@/lib/db';
import { customerRequests, customers, projects, tickets } from '@/db/schema';
import { projectAction } from '@/lib/action-auth';
import { commitWithEvents } from '@/lib/events';
import { getMemberProject } from '@/lib/project-access';
import {
  fail,
  refreshesData,
  refuse,
  requiredText,
  sentFields,
  type ActionResult,
} from '@/lib/server/action-kit';
import { getCustomerOptions, getIssueCustomerRequests } from '@/lib/customers';
import {
  CUSTOMER_DOMAINS_MAX,
  CUSTOMER_NAME_MAX,
  CUSTOMER_NOTES_MAX,
  CUSTOMER_TIER_MAX,
  IMPORTANCE_LABEL,
  INT_MAX,
  REQUEST_BODY_MAX,
  isCustomerStatus,
  isImportance,
  isPublicMailDomain,
  normalizeDomain,
  type CustomerOption,
  type CustomerStatus,
  type Importance,
  type IssueCustomerRequest,
} from '@/lib/customer-model';
import { formatNumber, m } from '@/lib/i18n';
import { formatIssueKey } from '@/lib/tickets';

export type CustomerActionResult<T = object> = ActionResult<T>;

const forbidden = m.auth_customers_forbidden;
const WRITE = { level: 'write', forbidden } as const;

const isId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 64;

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export interface CustomerInput {
  name?: string;
  domains?: string[];
  status?: CustomerStatus;
  tier?: string | null;
  revenue?: number | null;
  size?: number | null;
  ownerId?: string | null;
  notes?: string | null;
}

function validAmount(value: unknown, field: 'revenue' | 'size'): number | null {
  if (value == null || value === '') return null;
  const revenue = field === 'revenue';
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    refuse(revenue ? m.auth_customers_revenue_not_number() : m.auth_customers_size_not_number(), field);
  }
  const rounded = Math.round(value);
  if (rounded < 0 || rounded > INT_MAX) {
    refuse(revenue ? m.auth_customers_revenue_out_of_range() : m.auth_customers_size_out_of_range(), field);
  }
  return rounded;
}

async function validDomains(
  projectId: string,
  value: unknown,
  exceptId: string | null,
): Promise<string[]> {
  if (!Array.isArray(value)) refuse(m.auth_customers_invalid_domains(), 'domains');
  const domains: string[] = [];
  for (const raw of value) {
    if (typeof raw !== 'string') refuse(m.auth_customers_invalid_domains(), 'domains');
    const domain = normalizeDomain(raw);
    if (!domain) refuse(m.auth_customers_domain_invalid({ domain: raw.slice(0, 60) }), 'domains');
    if (isPublicMailDomain(domain)) {
      refuse(m.auth_customers_domain_public({ domain }), 'domains');
    }
    if (!domains.includes(domain)) domains.push(domain);
  }
  if (domains.length > CUSTOMER_DOMAINS_MAX) {
    refuse(m.auth_customers_domains_max({ max: CUSTOMER_DOMAINS_MAX }), 'domains');
  }
  if (domains.length === 0) return domains;

  // Intake matching needs a domain to identify one customer.
  const [taken] = await db
    .select({ name: customers.name, domains: customers.domains })
    .from(customers)
    .where(
      and(
        eq(customers.projectId, projectId),
        arrayOverlaps(customers.domains, domains),
        exceptId ? ne(customers.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  if (taken) {
    const clash = domains.find((d) => taken.domains.includes(d));
    refuse(m.auth_customers_domain_clash({ domain: clash ?? '', customer: taken.name }), 'domains');
  }
  return domains;
}

/** Validates the provided fields (absent = untouched). */
async function validateCustomerInput(projectId: string, input: CustomerInput, exceptId: string | null) {
  if (typeof input !== 'object' || input === null) refuse(m.auth_customers_invalid_input());
  return sentFields(input, {
    name: (value) => requiredText(value, 'name', CUSTOMER_NAME_MAX),
    status: (value) => (isCustomerStatus(value) ? value : refuse(m.auth_customers_invalid_status(), 'status')),
    tier: (value) => {
      if (value !== null && typeof value !== 'string') refuse(m.auth_customers_invalid_tier(), 'tier');
      const tier = value?.trim() ?? '';
      if (tier.length > CUSTOMER_TIER_MAX) refuse(m.auth_customers_tier_max({ max: CUSTOMER_TIER_MAX }), 'tier');
      return tier || null;
    },
    revenue: (value) => validAmount(value, 'revenue'),
    size: (value) => validAmount(value, 'size'),
    notes: (value) => {
      if (value !== null && typeof value !== 'string') refuse(m.auth_customers_invalid_notes(), 'notes');
      if ((value?.length ?? 0) > CUSTOMER_NOTES_MAX) {
        refuse(m.auth_customers_notes_max({ max: formatNumber(CUSTOMER_NOTES_MAX) }), 'notes');
      }
      return value?.trim() ? value : null;
    },
    ownerId: async (value) => {
      if (value !== null && !isId(value)) refuse(m.auth_customers_invalid_owner(), 'ownerId');
      if (value && !(await getMemberProject(projectId, value))) refuse(m.auth_customers_owner_not_member(), 'ownerId');
      return value;
    },
    domains: (value) => validDomains(projectId, value, exceptId),
  });
}

async function loadCustomer(projectId: string, customerId: unknown, field?: string) {
  if (!isId(customerId)) refuse(m.auth_customers_not_found(), field);
  const [row] = await db
    .select({ id: customers.id, name: customers.name })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.projectId, projectId)))
    .limit(1);
  return row ?? refuse(m.auth_customers_not_found(), field);
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

export const createCustomer = projectAction(WRITE, async (
  input: { projectId: string } & CustomerInput,
): Promise<CustomerActionResult<{ id: string }>> => {
  const { projectId } = input;
  const changes = await validateCustomerInput(projectId, { ...input, name: input.name ?? '' }, null);

  const now = new Date();
  const id = crypto.randomUUID();
  await db.insert(customers).values({
    id,
    projectId,
    name: changes.name!,
    domains: changes.domains ?? [],
    status: changes.status ?? 'active',
    tier: changes.tier ?? null,
    revenue: changes.revenue ?? null,
    size: changes.size ?? null,
    ownerId: changes.ownerId ?? null,
    notes: changes.notes ?? null,
    createdAt: now,
    updatedAt: now,
  });
  refreshesData();
  return { ok: true, id };
});

export const updateCustomer = projectAction(WRITE, async (input: {
  projectId: string;
  id: string;
  patch: CustomerInput;
}): Promise<CustomerActionResult> => {
  const customer = await loadCustomer(input.projectId, input.id);

  const changes = await validateCustomerInput(input.projectId, input.patch, customer.id);
  if (Object.keys(changes).length === 0) return { ok: true };

  await db
    .update(customers)
    .set({ ...changes, updatedAt: new Date() })
    .where(and(eq(customers.id, customer.id), eq(customers.projectId, input.projectId)));
  refreshesData();
  return { ok: true };
});

/** Admins only. Requests stay on their issues, unlinked (FK set null). */
export const deleteCustomer = projectAction({ level: 'admin', forbidden }, async (input: {
  projectId: string;
  id: string;
}): Promise<CustomerActionResult> => {
  const customer = await loadCustomer(input.projectId, input.id);
  await db
    .delete(customers)
    .where(and(eq(customers.id, customer.id), eq(customers.projectId, input.projectId)));
  refreshesData();
  return { ok: true };
});

// ---------------------------------------------------------------------------
// Customer requests on an issue
// ---------------------------------------------------------------------------

async function loadTicket(projectId: string, ticketId: unknown) {
  if (!isId(ticketId)) return null;
  const [row] = await db
    .select({
      id: tickets.id,
      number: tickets.ticketNumber,
      title: tickets.title,
      ticketKey: projects.ticketKey,
    })
    .from(tickets)
    .innerJoin(projects, eq(tickets.projectId, projects.id))
    .where(and(eq(tickets.id, ticketId), eq(tickets.projectId, projectId)))
    .limit(1);
  return row ? { id: row.id, key: formatIssueKey(row.ticketKey, row.number), title: row.title } : null;
}

export const getIssueCustomers = projectAction({ level: 'read', forbidden }, async (input: {
  projectId: string;
  ticketId: string;
}): Promise<CustomerActionResult<{ requests: IssueCustomerRequest[]; customers: CustomerOption[] }>> => {
  const ticket = await loadTicket(input.projectId, input.ticketId);
  if (!ticket) return fail(m.auth_customers_issue_not_found());
  const [requests, options] = await Promise.all([
    getIssueCustomerRequests(input.projectId, ticket.id),
    getCustomerOptions(input.projectId),
  ]);
  return { ok: true, requests, customers: options };
});

export const addCustomerRequest = projectAction(WRITE, async (input: {
  projectId: string;
  ticketId: string;
  /** An existing customer… */
  customerId?: string | null;
  /** …or a new one created by name. */
  newCustomerName?: string | null;
  importance?: Importance | null;
  body?: string;
}, { userId }): Promise<CustomerActionResult<{ id: string; customerId: string }>> => {
  const { projectId } = input;

  const ticket = await loadTicket(projectId, input.ticketId);
  if (!ticket) return fail(m.auth_customers_issue_not_found());
  if (input.importance != null && !isImportance(input.importance)) {
    return fail(m.auth_customers_invalid_importance(), 'importance');
  }
  const body = typeof input.body === 'string' ? input.body.trim() : '';
  if (body.length > REQUEST_BODY_MAX) {
    return fail(m.auth_customers_note_max({ max: formatNumber(REQUEST_BODY_MAX) }), 'body');
  }

  const now = new Date();
  const writes: BatchItem<'pg'>[] = [];
  let customer: { id: string; name: string } | null = null;
  if (input.customerId) {
    customer = await loadCustomer(projectId, input.customerId, 'customerId');
  } else {
    const name = requiredText(input.newCustomerName, 'name', CUSTOMER_NAME_MAX);
    customer = { id: crypto.randomUUID(), name };
    writes.push(
      db.insert(customers).values({
        id: customer.id,
        projectId,
        name,
        createdAt: now,
        updatedAt: now,
      }),
    );
  }

  const id = crypto.randomUUID();
  writes.push(
    db.insert(customerRequests).values({
      id,
      projectId,
      ticketId: ticket.id,
      customerId: customer.id,
      importance: input.importance ?? null,
      source: 'manual',
      body,
      createdAt: now,
    }),
  );

  // New customer, request and its activity line: one transaction.
  await commitWithEvents(writes, [
    {
      projectId,
      ticketId: ticket.id,
      actorId: userId,
      type: 'customer.request_added',
      data: {
        key: ticket.key,
        title: ticket.title,
        summary: `added a customer request from ${customer.name}${
          input.importance ? ` (${IMPORTANCE_LABEL[input.importance].toLowerCase()} importance)` : ''
        }`,
        customerId: customer.id,
        customerName: customer.name,
        requestId: id,
      },
    },
  ]);
  refreshesData();
  return { ok: true, id, customerId: customer.id };
});

async function loadRequest(projectId: string, requestId: unknown) {
  if (!isId(requestId)) refuse(m.auth_customers_request_not_found());
  const [row] = await db
    .select({
      id: customerRequests.id,
      ticketId: customerRequests.ticketId,
      source: customerRequests.source,
      customerName: customers.name,
    })
    .from(customerRequests)
    .leftJoin(customers, eq(customerRequests.customerId, customers.id))
    .where(and(eq(customerRequests.id, requestId), eq(customerRequests.projectId, projectId)))
    .limit(1);
  return row ?? refuse(m.auth_customers_request_not_found());
}

/** Importance and/or the linked customer (e.g. an intake request from an unknown domain). */
export const updateCustomerRequest = projectAction(WRITE, async (input: {
  projectId: string;
  id: string;
  importance?: Importance | null;
  customerId?: string | null;
}): Promise<CustomerActionResult> => {
  const request = await loadRequest(input.projectId, input.id);

  const changes = await sentFields(input, {
    importance: (value) =>
      value === null || isImportance(value) ? value : refuse(m.auth_customers_invalid_importance(), 'importance'),
    customerId: async (value) =>
      value === null ? null : (await loadCustomer(input.projectId, value, 'customerId')).id,
  });
  if (Object.keys(changes).length === 0) return { ok: true };

  await db
    .update(customerRequests)
    .set(changes)
    .where(and(eq(customerRequests.id, request.id), eq(customerRequests.projectId, input.projectId)));
  refreshesData();
  return { ok: true };
});

/**
 * Manual / API requests are deleted. Intake and Slack submissions are only
 * detached from the issue: the original submission stays on record.
 */
export const removeCustomerRequest = projectAction(WRITE, async (input: {
  projectId: string;
  id: string;
}, { userId }): Promise<CustomerActionResult> => {
  const request = await loadRequest(input.projectId, input.id);

  const scope = and(
    eq(customerRequests.id, request.id),
    eq(customerRequests.projectId, input.projectId),
  );
  const ticket = request.ticketId ? await loadTicket(input.projectId, request.ticketId) : null;
  // The removal and its activity line (on the issue, if it is still here): one transaction.
  await commitWithEvents(
    [
      request.source === 'intake' || request.source === 'slack'
        ? db.update(customerRequests).set({ ticketId: null }).where(scope)
        : db.delete(customerRequests).where(scope),
    ],
    ticket
      ? [
          {
            projectId: input.projectId,
            ticketId: ticket.id,
            actorId: userId,
            type: 'customer.request_removed',
            data: {
              key: ticket.key,
              title: ticket.title,
              summary: request.customerName
                ? `removed a customer request from ${request.customerName}`
                : 'removed a customer request',
              requestId: request.id,
            },
          },
        ]
      : [],
  );
  refreshesData();
  return { ok: true };
});
