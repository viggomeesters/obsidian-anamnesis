# Screenshots

The images in `docs/images/` are captures of the running plugin in a scratch vault, never of a personal vault. The family in them comes from `scripts/make-fixtures.mjs`.

| Image | Shows | Theme |
| --- | --- | --- |
| `overview-dark.png` | The overview of Robin | Dark |
| `complaints-dark.png` | The complaints, with *Neck pain* open | Dark |
| `trackers-light.png` | The tracker charts over a year | Light |

## Make them again

1. Make an empty scratch vault. Run `./scripts/check.sh` or `npm run build`, and copy `main.js`, `manifest.json` and `styles.css` to its `.obsidian/plugins/anamnesis/`.
2. Run `node scripts/make-fixtures.mjs <vault>`.
3. Open the vault, turn the plugin on, set its folder to `dossiers/anamnesis` and choose Robin. If the vault held other records before, restart Obsidian first.
4. Capture the plugin's view alone in a window of 1000 × 1020 at twice the pixel density, with the sidebars closed.

Look at each image before committing it: only Robin, Sam and Pip may be in it.
