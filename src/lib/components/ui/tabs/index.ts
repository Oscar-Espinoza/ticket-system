import Root from './tabs.svelte';
import List, { tabsListVariants, type TabsListVariant, type TabsListVariants } from './tabs-list.svelte';
import Trigger from './tabs-trigger.svelte';
import Content from './tabs-content.svelte';

export {
  Root as Tabs,
  List as TabsList,
  Trigger as TabsTrigger,
  Content as TabsContent,
  tabsListVariants,
  type TabsListVariant,
  type TabsListVariants,
};
