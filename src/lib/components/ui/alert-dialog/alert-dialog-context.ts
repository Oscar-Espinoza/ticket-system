import { createContext } from "svelte"

/** Closes the dialog around an AlertDialogAction. */
export const [getAlertDialogClose, setAlertDialogClose] = createContext<() => void>()
