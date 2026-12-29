# Design source of truth

These are the current design decisions. Requirements and IDs are in [SPEC.md](../SPEC.md).

## Product and interaction principles

Decided by the owner on 2026-11-29:

- Use a sleek, modern, native-inspired minimal design with readable, dense file lists and restrained decoration (D-02).
- Keep transitions short and smooth. They must not delay input and must respect Reduce Motion (D-02).
- Dragging between panes copies by default, and a modifier key moves instead. Show the action and destination before drop (D-04).
- Let people sort by name, size, kind, dates and tags, from the column headers or a native menu (D-09, D-14). The list keeps three columns: the last one shows the sorted field if it has no column of its own. Grouping puts a heading as tall as a row above each group, and the menu's button is blue while it's on. For the menu and grouping, follow the [prototype](https://claude.ai/artifact/B3kL4uYSv23WXj2xkSY8jb) linked in FLD-29. The link is private.
- Use English by default, with Czech as an option in settings (D-07).
- Before opening any folders, offer to set up file access once. Explain what it includes and let the user skip it (D-11).
- Hold ⌘ while dragging to move. A drop on a folder in the list goes inside it (owner, 2026-12-27).
- Use one sidebar for both panes, with pairs, favorites and locations. It can be folded to icons (D-12, FLD-20). Pairs are no longer in the title bar.
- The title bar has one set of buttons for the active pane: Back, Forward and Parent folder on the left, New folder, Sort and group, and Refresh on the right (D-15). A divider also separates the logo and name from the buttons (owner, 2026-12-28). Using one doesn't change the active pane, and the keyboard continues in its list. Go to path stays in each pane.
- The path row is 34 px high and shows as many folders as fit. The disk and the current folder always stay, and "…" replaces the folders left out after the disk. Only in panes up to 200 px wide does the row show just the current folder.
- Icons follow the P-Icons boards linked in FLD-31, approved by the owner on 2026-12-28. The link is private. The Mac's own disk is a laptop, and external disks keep the drive icon, so they differ in the folded sidebar too. Each file type has a small picture in its icon, and apps show their own icon (next point). Unknown types are an empty page. The type comes from the file's extension (`src/fileType.ts`), because asking macOS for it, as grouping by kind does, would slow down every list. Disk images use the archive picture.
- Apps show their own icon, following the P-Apps boards linked in FLD-34, approved by the owner on 2026-12-28. The link is private. It is 22 px in the same 20 px space as other icons, so names stay aligned. A blue "A" shows while it loads, or if it can't be loaded. Safari looks like any other app: not dimmed, no arrow, and visible when hidden files are off. Apps linked by the user keep the arrow. The list never waits for icons: only rows on screen ask for them, and they are kept until the app changes. Rust sends plain pixels for a listed app, and the interface draws them on a canvas, so the content security policy didn't have to be loosened.
- Images, PDFs and videos show a small preview in the list, following the P-Thumbs boards linked in FLD-35, approved by the owner on 2026-12-28. The link is private. A preview keeps its shape, is at most 24 × 20 px, and is centered in the same 20 px space as other icons. The icon of the type shows while it loads, or if macOS can't make one. Files that are only in the cloud keep that icon and get a small cloud after the name. The boards name iCloud, but Foldr says "the cloud", because macOS marks files of other cloud services the same way. macOS makes the previews and may keep them in its own cache, as it does for Finder. Foldr keeps them only in memory. The thumbnail view and its size slider come in later PRs.
- Each tab shows the list or thumbnails, following the same boards. Two title bar buttons before New folder choose the view for the active pane, also with ⌘1 (thumbnails) and ⌘2 (list). A thumbnail's picture is at most 112 × 90 px at first and keeps its shape. Videos have a small play mark, and other items show their larger icon. A name takes up to two lines, and a longer one is cut in the middle so its ending stays visible. There are no column headers, so when items are sorted by something other than the name, that value is under it. Arrow keys move between items and rows. ← and → go to the other pane only from the edge beside it, and only with a new key press. When the pane's width changes, the same items stay in view.
- With thumbnails, a slider in the pane's status bar changes their size, from 64 to 224 px in steps of 16, also with ⌘+ and ⌘−. Each tab remembers its size. The items on screen stay in view, and a selected item that is visible stays visible. In a narrow pane the slider is shorter and has no icons. Below 360 px it's hidden while items are selected, so there is room for how many. The shortcuts still work.
- Typing in the list or thumbnails selects the first item, in the order shown, whose name starts with the typed text (D-19). Capitals and accents don't matter. After a second without typing, or after another key or a click, a new name starts. If no name fits, the selection stays. Pressing the same letter again goes to the next item that starts with it.
- A pair can have one of 47 icons and one of 8 colors, following the P-Pairs boards linked in FLD-32, approved by the owner on 2026-12-28. The link is private. Without a choice it looks as before: blue initials in the folded sidebar, the two panes in the open one. The names of the icon and color are saved with the pair in the portable settings, never shapes or color values. A name that this version doesn't know shows the usual look and stays saved. Every name must therefore stay in `PairLook.tsx`.
- Settings open from the Foldr menu, or with ⌘,, in a small window of their own (D-16). Follow the P-Settings boards linked in FLD-33, approved by the owner on 2026-12-28. The link is private. The sections are Appearance, General and File access. A choice applies at once in both windows, and stays until Foldr quits if it can't be saved. The error then shows in the settings window. Escape, ⌘W and the close button close it, and it closes with the main window. It's as tall as its contents.
- The menu bar has the standard macOS items, in Foldr's language (`app_menu.rs`). macOS adds some of its own, in the Mac's language.
- Right-click menus are native macOS menus, so they look and work like those in other apps. For their contents, follow the prototype linked in FLD-22 (D-13).
- Always make the active pane and keyboard focus clear (AC-01, NFR-09).

## Visual system

- The owner approved the [clickable prototype](https://claude.ai/artifact/AQCud2KR6ZzHUzrZV8Q8BC)'s overall direction on 2026-11-29, including light and dark themes. The link is private. This approval doesn't make every detail in it a requirement.
- For the sidebar, follow variant A of the [sidebar prototype](https://claude.ai/artifact/Wm2HEm1wMJPviE9xU37Dc3), linked by the owner in FLD-20. The link is private.
- The open tab's bottom corners curve out into the pane below, with the same 8 px radius as its top corners (owner, 2026-12-27).
- For the folded sidebar that opens over the panes, follow the [prototype](https://claude.ai/artifact/9WVNazHadZDfRcGguByKhh), approved by the owner on 2026-12-28 in FLD-28. It opens after 120 ms and closes 180 ms after the pointer leaves. The icons stay in place. The space below a heading is the same as in the unfolded sidebar (owner, 2026-12-28). Its places and pairs have no tooltips, because those would cover the rows below. The link is private.
- [Approved logo](../assets/logo.png)
- [Original UI concept](../assets/ui-concept.png), kept as a reference

## Key screens and flows

The prototype shows both panes, tabs, saved pairs, settings, conflicts, transfers, errors and empty folders. It uses made-up files, so it doesn't prove native behavior or file safety.

## Open design questions

- **Proposal:** offer Skip, Keep both and Cancel for conflicts, with no Replace or folder merging.
- **Proposal:** use ← and → to switch panes when a file list is focused as a list. With thumbnails, they move between items first, as approved in FLD-35.
- **Needs testing:** VoiceOver, and the final design in the real app. The owner said the native test app felt good, but its basic UI is not the final design.
