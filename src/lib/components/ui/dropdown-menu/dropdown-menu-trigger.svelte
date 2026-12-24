<script lang="ts">
  import { DropdownMenu as MenuPrimitive } from "bits-ui"

  // `type`: bits leaves it out, and the button would submit a form around it.
  let { ref = $bindable(null), type = "button", ...restProps }: MenuPrimitive.TriggerProps = $props()
</script>

<MenuPrimitive.Trigger bind:ref data-slot="dropdown-menu-trigger" {type} {...restProps} />
