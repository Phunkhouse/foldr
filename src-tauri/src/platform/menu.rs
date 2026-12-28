//! A native macOS menu at a point in Foldr's window. The UI sends the texts and gets back which item was
//! chosen, so choosing one can only do what the UI could already ask for.
use super::apps::App;
use crate::library::Theme;
use objc2::{define_class, msg_send, rc::Retained, sel, ClassType, DefinedClass, MainThreadOnly};
use objc2_app_kit::{
    NSAppearance, NSAppearanceCustomization, NSAppearanceNameAqua, NSAppearanceNameDarkAqua,
    NSControlStateValueOn, NSEventModifierFlags, NSImage, NSMenu, NSMenuItem, NSWindow,
    NSWorkspace,
};
use objc2_foundation::{MainThreadMarker, NSObject, NSObjectProtocol, NSPoint, NSSize, NSString};
use serde::Deserialize;
use std::{cell::Cell, path::PathBuf};
use tauri::{Runtime, WebviewWindow};

/// The shortcut shown beside an item. It's only a reminder, because the menu closes with any key.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Key {
    Open,
    CopyTo,
    MoveTo,
    Trash,
    Rename,
    Copy,
    Paste,
    NewFolder,
    Info,
    Duplicate,
    /// It has an icon but no shortcut.
    Share,
}

/// Opens a submenu with the apps that can open a file.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenWith {
    pub entry: u64,
    /// Shown after the default app's name.
    pub default_text: String,
    /// The last item, for choosing any other app.
    pub other_text: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuItem {
    pub text: String,
    pub key: Option<Key>,
    pub enabled: bool,
    /// It works only with files on the clipboard, such as Paste.
    pub needs_files: bool,
    pub open_with: Option<OpenWith>,
    /// A plain submenu. Each one is numbered like an item right after this one.
    #[serde(default)]
    pub submenu: Vec<SubmenuItem>,
    /// Shows a check mark.
    #[serde(default)]
    pub checked: bool,
    /// A title above the items after it. It can't be chosen.
    #[serde(default)]
    pub heading: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SubmenuItem {
    pub text: String,
    /// Shows a check mark.
    #[serde(default)]
    pub checked: bool,
    /// Shows a line above it.
    #[serde(default)]
    pub line: bool,
}

/// The number of the chosen item, counted across all groups. For an app in the submenu, it's the number
/// of the item that opened the submenu.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Chosen {
    Item(usize),
    App(usize, PathBuf),
    OtherApp(usize),
}

impl Key {
    fn shortcut(self) -> (&'static str, NSEventModifierFlags) {
        let cmd = NSEventModifierFlags::Command;
        let shift = cmd | NSEventModifierFlags::Shift;
        match self {
            // The code AppKit uses for ↓.
            Self::Open => ("\u{f701}", cmd),
            Self::CopyTo => ("c", shift),
            Self::MoveTo => ("m", shift),
            Self::Trash => ("\u{8}", cmd),
            Self::Rename => ("\r", NSEventModifierFlags::empty()),
            Self::Copy => ("c", cmd),
            Self::Paste => ("v", cmd),
            Self::NewFolder => ("n", shift),
            Self::Info => ("i", cmd),
            Self::Duplicate => ("d", cmd),
            Self::Share => ("", NSEventModifierFlags::empty()),
        }
    }
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and Target doesn't implement Drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = Cell<Option<usize>>]
    struct Target;

    impl Target {
        #[unsafe(method(choose:))]
        fn choose(&self, item: &NSMenuItem) {
            self.ivars().set(usize::try_from(item.tag()).ok());
        }
    }
);

impl Target {
    fn new(main: MainThreadMarker) -> Retained<Self> {
        let this = Self::alloc(main).set_ivars(Cell::new(None));
        unsafe { msg_send![super(this), init] }
    }
}

/// The menu's rows report their position in `choices`.
struct Builder<'a> {
    target: &'a Target,
    main: MainThreadMarker,
    choices: Vec<Chosen>,
}

impl Builder<'_> {
    fn row(&mut self, text: &str, key: Option<Key>, choice: Chosen) -> Retained<NSMenuItem> {
        let (key, modifiers) = key.map_or(("", NSEventModifierFlags::empty()), Key::shortcut);
        // SAFETY: the target implements this action, and it outlives the menu.
        let row = unsafe {
            let row = NSMenuItem::initWithTitle_action_keyEquivalent(
                NSMenuItem::alloc(self.main),
                &NSString::from_str(text),
                Some(sel!(choose:)),
                &NSString::from_str(key),
            );
            row.setTarget(Some(self.target));
            row
        };
        row.setKeyEquivalentModifierMask(modifiers);
        row.setTag(self.choices.len() as isize);
        self.choices.push(choice);
        row
    }

    fn menu(&self) -> Retained<NSMenu> {
        let menu = NSMenu::new(self.main);
        menu.setAutoenablesItems(false);
        menu
    }

    fn build(&mut self, groups: &[Vec<MenuItem>], apps: &[App]) -> Retained<NSMenu> {
        let menu = self.menu();
        let mut number = 0;
        for (i, group) in groups.iter().enumerate() {
            if i > 0 {
                menu.addItem(&NSMenuItem::separatorItem(self.main));
            }
            for item in group {
                if item.heading {
                    menu.addItem(&self.heading(&item.text));
                    number += 1;
                    continue;
                }
                let row = self.row(&item.text, item.key, Chosen::Item(number));
                row.setEnabled(item.enabled);
                if item.checked {
                    row.setState(NSControlStateValueOn);
                }
                let symbol = match item.key {
                    Some(Key::Trash) => Some("trash"),
                    Some(Key::Share) => Some("square.and.arrow.up"),
                    _ => None,
                };
                if let Some(symbol) = symbol {
                    let image = NSImage::imageWithSystemSymbolName_accessibilityDescription(
                        &NSString::from_str(symbol),
                        None,
                    );
                    row.setImage(image.as_deref());
                    show_image(&row);
                }
                if item.open_with.is_some() || !item.submenu.is_empty() {
                    // Clicking the item itself must only open the submenu, not choose it.
                    // SAFETY: an item without an action does nothing.
                    unsafe {
                        row.setAction(None);
                        row.setTarget(None);
                    }
                }
                if let Some(open_with) = &item.open_with {
                    row.setSubmenu(Some(&self.apps(open_with, apps, number)));
                }
                menu.addItem(&row);
                number += 1;
                if !item.submenu.is_empty() {
                    row.setSubmenu(Some(&self.submenu(&item.submenu, number)));
                    number += item.submenu.len();
                }
            }
        }
        menu
    }

    fn heading(&self, text: &str) -> Retained<NSMenuItem> {
        let text = NSString::from_str(text);
        // Before macOS 14, there were no headings, so use a dimmed item.
        let known = NSMenuItem::class().class_method(sel!(sectionHeaderWithTitle:));
        if known.is_some() {
            return NSMenuItem::sectionHeaderWithTitle(&text, self.main);
        }
        let row = NSMenuItem::new(self.main);
        row.setTitle(&text);
        row.setEnabled(false);
        row
    }

    fn submenu(&mut self, items: &[SubmenuItem], first: usize) -> Retained<NSMenu> {
        let menu = self.menu();
        for (i, item) in items.iter().enumerate() {
            if item.line {
                menu.addItem(&NSMenuItem::separatorItem(self.main));
            }
            let row = self.row(&item.text, None, Chosen::Item(first + i));
            if item.checked {
                row.setState(NSControlStateValueOn);
            }
            menu.addItem(&row);
        }
        menu
    }

    /// The first app is the default one.
    fn apps(&mut self, texts: &OpenWith, apps: &[App], number: usize) -> Retained<NSMenu> {
        let menu = self.menu();
        for (i, app) in apps.iter().enumerate() {
            let text = match i {
                0 => format!("{} ({})", app.name, texts.default_text),
                _ => app.name.clone(),
            };
            let row = self.row(&text, None, Chosen::App(number, app.path.clone()));
            if let Some(path) = app.path.to_str() {
                let icon = NSWorkspace::sharedWorkspace().iconForFile(&NSString::from_str(path));
                icon.setSize(NSSize::new(16.0, 16.0));
                row.setImage(Some(&icon));
                show_image(&row);
            }
            menu.addItem(&row);
        }
        if !apps.is_empty() {
            menu.addItem(&NSMenuItem::separatorItem(self.main));
        }
        menu.addItem(&self.row(&texts.other_text, None, Chosen::OtherApp(number)));
        menu
    }
}

/// macOS 27 and later hide most images in menus. The bindings Foldr uses don't have this setting yet.
fn show_image(item: &NSMenuItem) {
    const VISIBLE: isize = 1;
    if item.respondsToSelector(sel!(setPreferredImageVisibility:)) {
        // SAFETY: the item has this setter, which takes an NSInteger.
        unsafe { msg_send![item, setPreferredImageVisibility: VISIBLE] }
    }
}

/// Menus and panels follow the theme chosen in Foldr, not only the one in macOS.
pub fn appearance(theme: Theme) -> Option<Retained<NSAppearance>> {
    let name = match theme {
        Theme::System => return None,
        Theme::Light => unsafe { NSAppearanceNameAqua },
        Theme::Dark => unsafe { NSAppearanceNameDarkAqua },
    };
    NSAppearance::appearanceNamed(name)
}

/// Show the menu and wait until it closes. `x` and `y` are in points from the top left of the window.
/// Call this on the main thread.
pub fn show_menu<R: Runtime>(
    window: &WebviewWindow<R>,
    groups: &[Vec<MenuItem>],
    apps: &[App],
    (x, y): (f64, f64),
    theme: Theme,
) -> Option<Chosen> {
    let main = MainThreadMarker::new()?;
    // SAFETY: Tauri returns its own open window, and this is the main thread.
    let window: &NSWindow = unsafe { window.ns_window().ok()?.cast::<NSWindow>().as_ref()? };
    let height = window.contentView()?.frame().size.height;
    let target = Target::new(main);
    let mut builder = Builder {
        target: &target,
        main,
        choices: vec![],
    };
    let menu = builder.build(groups, apps);
    if let Some(look) = appearance(theme) {
        menu.setAppearance(Some(&look));
    }
    let point = window.convertPointToScreen(NSPoint::new(x, height - y));
    menu.popUpMenuPositioningItem_atLocation_inView(None, point, None);
    let mut choices = builder.choices;
    let chosen = target.ivars().get()?;
    (chosen < choices.len()).then(|| choices.swap_remove(chosen))
}
