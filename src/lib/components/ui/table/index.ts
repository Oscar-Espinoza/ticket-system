/*
 * Plain table elements. On Table the `ref` is the <table>, inside the scroll container.
 * Row selection styling uses `data-state="selected"` on TableRow.
 */
import Root from './table.svelte';
import Header from './table-header.svelte';
import Body from './table-body.svelte';
import Head from './table-head.svelte';
import Row from './table-row.svelte';
import Cell from './table-cell.svelte';

export {
  Root as Table,
  Header as TableHeader,
  Body as TableBody,
  Head as TableHead,
  Row as TableRow,
  Cell as TableCell,
};
