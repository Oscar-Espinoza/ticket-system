/**
 * Works like cmdk: CommandItem's `onSelect` gets the item's value, and `e.preventDefault()` in
 * `onkeydown` skips the built-in keys. CommandDialog does not add a <Command>: put one inside it.
 */
import Command from "./command.svelte"
import CommandDialog from "./command-dialog.svelte"
import CommandInput from "./command-input.svelte"
import CommandList from "./command-list.svelte"
import CommandEmpty from "./command-empty.svelte"
import CommandGroup from "./command-group.svelte"
import CommandItem from "./command-item.svelte"
import CommandShortcut from "./command-shortcut.svelte"
import CommandSeparator from "./command-separator.svelte"

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
}
