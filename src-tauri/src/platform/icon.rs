//! The icons of apps, as plain pixels, so the interface needs no permission to load images.
use objc2::{rc::autoreleasepool, AllocAnyThread};
use objc2_app_kit::{
    NSBitmapImageRep, NSColorSpace, NSCompositingOperation, NSDeviceRGBColorSpace,
    NSGraphicsContext, NSWorkspace,
};
use objc2_foundation::{NSPoint, NSRect, NSSize, NSString};
use std::{path::Path, ptr::null_mut};

/// Icons are 22 points wide in the list, and Mac screens have up to 2 pixels for each point.
const SIDE: usize = 44;
const LENGTH: usize = SIDE * SIDE * 4;

/// The app's icon, 44 × 44 pixels: red, green, blue and alpha for each one, from the top left.
pub fn app_icon(app: &Path) -> Option<Vec<u8>> {
    let app = NSString::from_str(app.to_str()?);
    autoreleasepool(|_| {
        // SAFETY: without buffers of ours, macOS makes its own for these sizes.
        let rep = unsafe {
            NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
                NSBitmapImageRep::alloc(),
                null_mut(),
                SIDE as isize,
                SIDE as isize,
                8,
                4,
                true,
                false,
                NSDeviceRGBColorSpace,
                (SIDE * 4) as isize,
                32,
            )
        }?;
        // The interface draws in sRGB.
        let rep = rep.bitmapImageRepByRetaggingWithColorSpace(&NSColorSpace::sRGBColorSpace())?;
        let context = NSGraphicsContext::graphicsContextWithBitmapImageRep(&rep)?;
        let icon = NSWorkspace::sharedWorkspace().iconForFile(&app);
        let whole = NSRect::new(
            NSPoint::new(0.0, 0.0),
            NSSize::new(SIDE as f64, SIDE as f64),
        );
        // Each thread has its own current context.
        NSGraphicsContext::saveGraphicsState_class();
        NSGraphicsContext::setCurrentContext(Some(&context));
        icon.drawInRect_fromRect_operation_fraction(
            whole,
            NSRect::ZERO,
            NSCompositingOperation::Copy,
            1.0,
        );
        context.flushGraphics();
        NSGraphicsContext::restoreGraphicsState_class();
        let data = rep.bitmapData();
        if data.is_null() || rep.bytesPerRow() != (SIDE * 4) as isize {
            return None;
        }
        // SAFETY: the buffer has 44 rows of this length and lives as long as `rep`.
        let mut pixels = unsafe { std::slice::from_raw_parts(data, LENGTH) }.to_vec();
        plain_colors(&mut pixels);
        Some(pixels)
    })
}

/// macOS stores colors already multiplied by alpha. The interface needs them without it.
fn plain_colors(pixels: &mut [u8]) {
    for pixel in pixels.as_chunks_mut::<4>().0 {
        let alpha = u32::from(pixel[3]);
        if alpha == 0 || alpha == 255 {
            continue;
        }
        for color in &mut pixel[..3] {
            *color = ((u32::from(*color) * 255 + alpha / 2) / alpha).min(255) as u8;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_app_has_its_own_icon() {
        let icon = |name| app_icon(&Path::new("/System/Applications").join(name)).unwrap();
        let (calculator, calendar) = (icon("Calculator.app"), icon("Calendar.app"));
        assert_eq!(calculator.len(), LENGTH);
        assert_ne!(calculator, calendar);
        // The corners are empty and the middle isn't.
        assert_eq!(calculator[3], 0);
        assert_eq!(calculator[(SIDE / 2 * SIDE + SIDE / 2) * 4 + 3], 255);
    }

    #[test]
    fn half_transparent_colors_get_their_full_value_back() {
        let mut pixels = [64, 128, 0, 128, 9, 9, 9, 255, 0, 0, 0, 0];
        plain_colors(&mut pixels);
        assert_eq!(pixels, [128, 255, 0, 128, 9, 9, 9, 255, 0, 0, 0, 0]);
    }
}
