# The brand of WebKrnl

| File                                        | Use it for                                                                                                             |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `krnl-logo-light.svg`, `krnl-logo-dark.svg` | The full logo: the header of the website and the title of the README. Not lower than 40 px, because the name is small. |
| `krnl-mark-light.svg`, `krnl-mark-dark.svg` | The favicon, an icon, and the title of a package.                                                                      |
| `krnl-text-light.svg`, `krnl-text-dark.svg` | An inline place, such as a line of text or a low bar, in place of the full logo. Not lower than 20 px.                 |
| `avatar.png`                                | The picture of an organization or a bot. 512 × 512.                                                                    |
| `social-preview.png`                        | The preview of a link to the repository. 1280 × 640.                                                                   |

"Light" is for a light background, and "dark" is for a dark one.

## Colors

| Part of the mark       | Light     | Dark      |
| ---------------------- | --------- | --------- |
| The large square       | `#1f2124` | `#e4e5e7` |
| The second square      | `#55585e` | `#a9adb3` |
| The third square       | `#cdd0d4` | `#43474d` |
| The core, and the name | `#3f8a5c` | `#74b98e` |

`#3f8a5c` has a contrast of only 4.2:1 on white. For text on a light background, use `#1f5a37`: the same green, but darker.

On the website, four parts are green: the header, the bar below it and the two sidebars. In the light theme, the header and the bar are `#74b98e`, the green of the letters in the light logo. The sidebars go from `#e3f2e8` to `#d6ece0`. Their text is dark (`#1f2124`). In the dark theme, all four go from `#1f5a37` to `#2a6843`, with light text. The rest has the grays of the mark. The high-contrast themes have plain colors.

## Sizes

The mark is 104 wide. Its squares are 104, 58, 34 and 16, each 8 from the edge of the one before. The corners are 10, 8, 6 and 3. The website takes its spaces and its corners from these numbers (`tsdocurator.config.yaml`).

The name has the font [Fredericka the Great](https://fonts.google.com/specimen/Fredericka+the+Great). The files have outlines, so they need no font.
