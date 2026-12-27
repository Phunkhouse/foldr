//! A native macOS menu at a point in Foldr's window. The UI sends the texts and gets back which item was
//! chosen, so choosing one can only do what the UI could already ask for.
use crate::library::Theme;
use objc2::{define_class, msg_send, rc::Retained, sel, DefinedClass, MainThreadOnly};
use objc2_app_kit::{
    NSAppearance, NSAppearanceCustomization, NSAppearanceNameAqua, NSAppearanceNameDarkAqua,
    NSEventModifierFlags, NSImage, NSMenu, NSMenuItem, NSWindow,
};
use objc2_foundation::{MainThreadMarker, NSObject, NSObjectProtocol, NSPoint, NSString};
use serde::Deserialize;
use std::cell::Cell;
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
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuItem {
    pub text: String,
    pub key: Option<Key>,
    pub enabled: bool,
    /// It works only with files on the clipboard, such as Paste.
    pub needs_files: bool,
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
        }
    }
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and Chosen doesn't implement Drop.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[ivars = Cell<Option<usize>>]
    struct Chosen;

    impl Chosen {
        #[unsafe(method(choose:))]
        fn choose(&self, item: &NSMenuItem) {
            self.ivars().set(usize::try_from(item.tag()).ok());
        }
    }
);

impl Chosen {
    fn new(main: MainThreadMarker) -> Retained<Self> {
        let this = Self::alloc(main).set_ivars(Cell::new(None));
        unsafe { msg_send![super(this), init] }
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

/// The items are numbered across all groups, with a line between the groups.
fn build(groups: &[Vec<MenuItem>], target: &Chosen, main: MainThreadMarker) -> Retained<NSMenu> {
    let menu = NSMenu::new(main);
    menu.setAutoenablesItems(false);
    let mut tag = 0;
    for (i, group) in groups.iter().enumerate() {
        if i > 0 {
            menu.addItem(&NSMenuItem::separatorItem(main));
        }
        for item in group {
            let (key, modifiers) = item
                .key
                .map_or(("", NSEventModifierFlags::empty()), Key::shortcut);
            // SAFETY: the target implements this action, and it outlives the menu.
            let row = unsafe {
                let row = NSMenuItem::initWithTitle_action_keyEquivalent(
                    NSMenuItem::alloc(main),
                    &NSString::from_str(&item.text),
                    Some(sel!(choose:)),
                    &NSString::from_str(key),
                );
                row.setTarget(Some(target));
                row
            };
            row.setKeyEquivalentModifierMask(modifiers);
            row.setEnabled(item.enabled);
            row.setTag(tag);
            if item.key == Some(Key::Trash) {
                let trash = NSString::from_str("trash");
                let image =
                    NSImage::imageWithSystemSymbolName_accessibilityDescription(&trash, None);
                row.setImage(image.as_deref());
                show_image(&row);
            }
            menu.addItem(&row);
            tag += 1;
        }
    }
    menu
}

/// Show the menu and wait until it closes. `x` and `y` are in points from the top left of the window.
/// Call this on the main thread.
pub fn show_menu<R: Runtime>(
    window: &WebviewWindow<R>,
    groups: &[Vec<MenuItem>],
    (x, y): (f64, f64),
    theme: Theme,
) -> Option<usize> {
    let main = MainThreadMarker::new()?;
    // SAFETY: Tauri returns its own open window, and this is the main thread.
    let window: &NSWindow = unsafe { window.ns_window().ok()?.cast::<NSWindow>().as_ref()? };
    let height = window.contentView()?.frame().size.height;
    let target = Chosen::new(main);
    let menu = build(groups, &target, main);
    // The menu follows the theme chosen in Foldr, not only the one in macOS.
    let name = match theme {
        Theme::System => None,
        Theme::Light => Some(unsafe { NSAppearanceNameAqua }),
        Theme::Dark => Some(unsafe { NSAppearanceNameDarkAqua }),
    };
    if let Some(look) = name.and_then(NSAppearance::appearanceNamed) {
        menu.setAppearance(Some(&look));
    }
    let point = window.convertPointToScreen(NSPoint::new(x, height - y));
    menu.popUpMenuPositioningItem_atLocation_inView(None, point, None);
    target.ivars().get()
}
