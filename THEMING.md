# Workspace branding

For an installation-wide rebrand, edit [src/lib/branding.ts](src/lib/branding.ts). Set `defaults`, `mark` and `fallbackName` together. Rebuild to apply the defaults. The three variable fonts and their SIL licences are in [public/fonts](public/fonts).

| Input | Accepted values |
| --- | --- |
| `brand` | Six-digit sRGB hex for actions, focus and charts |
| `neutral` | Six-digit sRGB hex tint for background, surfaces, borders and type |
| `radius` | 6, 12 or 16 pixels. Controls and chips scale down from this value |
| `font` | DM Sans, Manrope or Space Grotesk. Titles use Space Grotesk, paired with Manrope when the body is Space Grotesk |
| `mark` | A filled SVG path in a 32 × 32 view box, drawn in the resolved brand colour |
| `name` | Optional wordmark of up to 18 characters. Defaults to the workspace name, with `fallbackName` for unscoped views |

## Change one workspace

Owners and admins can open **Settings → Branding** and choose the workspace. Changes stay in the preview until **Save changes**. The preview has its own light and dark switch. **Restore defaults** followed by **Save changes** clears the override. A wordmark does not rename the workspace or change its URL.

A logo upload accepts PNG, JPEG, WebP or SVG up to 2 MB. The browser rasterizes it to a 96 × 96 PNG, picks a light or dark plate from its visible pixels, and saves the bounded data URI and plate colour. Inspect fine details and multicolour artwork in both modes. Logos, avatars and attachments have their own colours.

Migration 0019 adds the nullable `workspace.branding` JSONB column. Existing rows inherit the defaults without a backfill. Writes validate a closed record and check admin membership in the update. The dashboard loads identities only for the viewer's workspaces. A project selects its own workspace, a workspace URL selects by slug, and general pages use the sole membership if unambiguous. Unscoped projects and users outside the workspace see the installation defaults. Appearance mode remains a personal device preference.

## Contrast

The same resolver generates both server-rendered CSS and the live preview. It bounds neutral surfaces, converts sRGB channels to linear light and computes relative luminance using 0.2126, 0.7152 and 0.0722. Contrast is (lighter + 0.05) / (darker + 0.05).

Colours step toward white in dark mode or black in light mode until they pass on the supported surfaces. Main text targets 7∶1, secondary text 5.5∶1 and muted text 4.6∶1. The accent and seven semantic families target 4.65∶1, including their badge tints. The families mix in 7.7% of the brand. Custom workflow and label hues map to a resolved family. Primary actions use the higher-contrast black or white ink. The entered hex stays intact even when the rendered accent needs adjustment.

Run `npx vitest run src/tests/branding.test.ts` to exercise extreme colours, input validation and workspace selection. Verify board, list and branding at desktop and phone widths in both modes, including the focus outline, labels and real logo.
