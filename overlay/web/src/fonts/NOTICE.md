# uncode-symbols.woff2

Icon glyphs for the terminal, so that prompts written for a Nerd Font (powerlevel10k, eza --icons, ...)
render in the page. It is a **subset** of `GeistMonoNerdFontMono-Regular.otf` from
[Nerd Fonts](https://github.com/ryanoasis/nerd-fonts) v3.5.1 (`GeistMono.tar.xz`, sha256
`d3ba4a7418cde16963fda0caa4f7ae866c509e0a864ec21e393455e1906e070c`):

- Only the Private Use Area (U+E000-F8FF) and Supplementary PUA-A (U+F0000-FFFFD), where the icons are.
  No Latin glyphs: the text still comes from Geist Mono (`style.css`).
- The *Mono* variant on purpose: its icons are one cell (0.6 em) wide, like Geist Mono's letters.
  The "Symbols Only" font has 1 em icons, which would push every row out of the grid.
- Hinting and layout features dropped, WOFF2. Made with `pyftsubset` (fonttools).
- Loaded lazily (`unicode-range`): the browser fetches it only when an icon is first shown.

## Licences

Nerd Fonts is MIT (Copyright (c) 2014 Ryan L McIntyre); Geist Mono is SIL OFL 1.1 (Copyright (c) 2023
Vercel, in collaboration with basement.studio; no Reserved Font Name is declared). The glyphs come from
these icon sets, each under its own licence (Nerd Fonts' README):

| Icon set | Licence |
| --- | --- |
| Codicons | CC BY 4.0 (https://github.com/microsoft/vscode-codicons) |
| Font Awesome | CC BY 4.0 (https://github.com/FortAwesome/Font-Awesome) |
| Font Awesome Extension, Octicons, Devicons, Seti-UI, Powerline (+ Extra), Power Symbols, extraglyphs | MIT |
| Material Design | Apache 2.0 (https://github.com/Templarian/MaterialDesign-Font) |
| Weather Icons, Pomicons | SIL OFL 1.1 |
| Font Logos | unlicensed upstream |

CC BY 4.0 requires attribution: this file is that attribution for Codicons (Microsoft) and Font Awesome
(Fonticons, Inc.). Full texts: the LICENSE of the Nerd Fonts release above.
