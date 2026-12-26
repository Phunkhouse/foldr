//! Restores the main window only if it can be reached on a connected display.
use crate::library::WindowBox;

pub const MIN_WIDTH: f64 = 720.0;
pub const MIN_HEIGHT: f64 = 440.0;
/// This much of the title bar must be visible so the window can be dragged.
const REACHABLE: f64 = 120.0;
const TITLE_BAR: f64 = 30.0;

/// `displays` are in logical points.
pub fn restore(saved: Option<WindowBox>, displays: &[WindowBox]) -> Option<WindowBox> {
    let mut w = saved?;
    if ![w.x, w.y, w.width, w.height].iter().all(|v| v.is_finite()) {
        return None;
    }
    let overlap = |a: f64, a_len: f64, b: f64, b_len: f64| (a + a_len).min(b + b_len) - a.max(b);
    w.width = w.width.max(MIN_WIDTH);
    w.height = w.height.max(MIN_HEIGHT);
    let display = displays.iter().find(|d| {
        overlap(w.x, w.width, d.x, d.width) >= REACHABLE
            && w.y >= d.y
            && overlap(w.y, TITLE_BAR, d.y, d.height) >= TITLE_BAR
    })?;
    w.width = w.width.min(display.width.max(MIN_WIDTH));
    w.height = w.height.min(display.height.max(MIN_HEIGHT));
    Some(w)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(x: f64, y: f64, width: f64, height: f64) -> WindowBox {
        WindowBox {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn restores_only_reachable_windows() {
        let laptop = at(0.0, 0.0, 1512.0, 982.0);
        let external = at(1512.0, -200.0, 2560.0, 1440.0);
        let normal = at(100.0, 80.0, 1200.0, 760.0);
        let on_external = at(2000.0, -150.0, 1200.0, 760.0);

        assert_eq!(restore(Some(normal), &[laptop]), Some(normal));
        assert_eq!(
            restore(Some(on_external), &[laptop, external]),
            Some(on_external)
        );
        // The external display has been disconnected.
        assert_eq!(restore(Some(on_external), &[laptop]), None);
        // The title bar is out of reach.
        assert_eq!(
            restore(Some(at(100.0, -50.0, 1200.0, 760.0)), &[laptop]),
            None
        );
        assert_eq!(
            restore(Some(at(1450.0, 80.0, 1200.0, 760.0)), &[laptop]),
            None
        );
        assert_eq!(
            restore(Some(at(f64::NAN, 0.0, 900.0, 600.0)), &[laptop]),
            None
        );
        assert_eq!(restore(None, &[laptop]), None);
    }

    #[test]
    fn keeps_a_usable_size() {
        let laptop = at(0.0, 0.0, 1512.0, 982.0);
        assert_eq!(
            restore(Some(at(10.0, 30.0, 10.0, 10.0)), &[laptop]),
            Some(at(10.0, 30.0, MIN_WIDTH, MIN_HEIGHT))
        );
        assert_eq!(
            restore(Some(at(0.0, 30.0, 9000.0, 9000.0)), &[laptop]),
            Some(at(0.0, 30.0, 1512.0, 982.0))
        );
    }
}
