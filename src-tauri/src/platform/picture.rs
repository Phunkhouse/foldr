//! App icons and previews as plain pixels, so the interface needs no permission to load images.
use crate::library::ThumbnailSize;
use block2::RcBlock;
use objc2::{rc::autoreleasepool, AllocAnyThread};
use objc2_app_kit::{
    NSBitmapImageRep, NSColorSpace, NSCompositingOperation, NSDeviceRGBColorSpace,
    NSGraphicsContext, NSImage, NSWorkspace,
};
use objc2_foundation::{NSError, NSPoint, NSRect, NSSize, NSString, NSURL};
use objc2_quick_look_thumbnailing::{
    QLThumbnailGenerationRequest, QLThumbnailGenerationRequestRepresentationTypes,
    QLThumbnailGenerator, QLThumbnailRepresentation,
};
use std::{path::Path, ptr::null_mut, sync::mpsc, time::Duration};

/// Mac screens have up to 2 pixels for each point.
const SCALE: usize = 2;
/// The most a picture can take, in points.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PictureSize {
    /// App icons are square.
    icon: usize,
    preview: (usize, usize),
}

impl PictureSize {
    /// For a thumbnail of this width, or without one, for the list. Other sizes would only waste memory.
    pub fn new(thumbnail: Option<u32>) -> Self {
        let Some(width) = thumbnail else {
            return Self {
                icon: 22,
                preview: (24, 20),
            };
        };
        let width = width.clamp(ThumbnailSize::MIN, ThumbnailSize::MAX) as usize;
        Self {
            icon: width * 77 / 100,
            preview: (width, (width * 4).div_ceil(5)),
        }
    }
}

/// A file on a slow disk may take a while.
const WAIT: Duration = Duration::from_secs(20);

pub struct Picture {
    width: usize,
    height: usize,
    /// Red, green, blue and alpha for each pixel, from the top left.
    pixels: Vec<u8>,
}

impl Picture {
    /// The width and height as 4 bytes each, and then the pixels.
    pub fn into_bytes(self) -> Vec<u8> {
        let mut bytes = Vec::with_capacity(8 + self.pixels.len());
        for side in [self.width, self.height] {
            bytes.extend((side as u32).to_le_bytes());
        }
        bytes.extend(self.pixels);
        bytes
    }
}

pub fn app_icon(app: &Path, size: PictureSize) -> Option<Picture> {
    let app = NSString::from_str(app.to_str()?);
    autoreleasepool(|_| {
        let icon = NSWorkspace::sharedWorkspace().iconForFile(&app);
        draw(&icon, size.icon * SCALE, size.icon * SCALE)
    })
}

/// A preview of an image, PDF or video, in its own shape. `Ok(None)` means macOS can't make one.
/// `Err` means it took too long. macOS makes it in a separate process, so a damaged file can't harm
/// Foldr. The file must be on this Mac, because reading it could download it.
pub fn preview(file: &Path, size: PictureSize) -> Result<Option<Picture>, mpsc::RecvTimeoutError> {
    let Some(path) = file.to_str() else {
        return Ok(None);
    };
    let (send, receive) = mpsc::channel();
    let (width, height) = size.preview;
    autoreleasepool(|_| {
        // SAFETY: the arguments have the documented types, and the scale isn't zero.
        let request = unsafe {
            QLThumbnailGenerationRequest::initWithFileAtURL_size_scale_representationTypes(
                QLThumbnailGenerationRequest::alloc(),
                &NSURL::fileURLWithPath(&NSString::from_str(path)),
                NSSize::new(width as f64, height as f64),
                SCALE as f64,
                // Without this limit, macOS sends the icon of the file's type instead.
                QLThumbnailGenerationRequestRepresentationTypes::Thumbnail,
            )
        };
        let done = RcBlock::new(
            move |made: *mut QLThumbnailRepresentation, _: *mut NSError| {
                // SAFETY: macOS passes a valid preview or null.
                let made = unsafe { made.as_ref() };
                // Nobody receives this after the time limit.
                let _ = send.send(made.and_then(|made| draw_whole(made, size)));
            },
        );
        // SAFETY: the generator can be used from any thread and keeps the block as long as it needs it.
        unsafe {
            let generator = QLThumbnailGenerator::sharedGenerator();
            generator.generateBestRepresentationForRequest_completionHandler(&request, &done);
            receive
                .recv_timeout(WAIT)
                .inspect_err(|_| generator.cancelRequest(&request))
        }
    })
}

/// Draws a preview in the size macOS made it, which is never larger than Foldr asked for.
fn draw_whole(made: &QLThumbnailRepresentation, size: PictureSize) -> Option<Picture> {
    // SAFETY: a finished preview has both images, and any thread may read them.
    let (image, pixels) = unsafe { (made.NSImage(), made.CGImage()) };
    // `NSImage` counts its pixels for the screen in use, so it would say half on one that isn't Retina.
    let made = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), &pixels);
    let side = |pixels: isize, most: usize| {
        let pixels = usize::try_from(pixels).ok()?;
        (1..=most * SCALE).contains(&pixels).then_some(pixels)
    };
    draw(
        &image,
        side(made.pixelsWide(), size.preview.0)?,
        side(made.pixelsHigh(), size.preview.1)?,
    )
}

fn draw(image: &NSImage, width: usize, height: usize) -> Option<Picture> {
    let row = width * 4;
    // SAFETY: without buffers of ours, macOS makes its own for these sizes.
    let rep = unsafe {
        NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
            NSBitmapImageRep::alloc(),
            null_mut(),
            width as isize,
            height as isize,
            8,
            4,
            true,
            false,
            NSDeviceRGBColorSpace,
            row as isize,
            32,
        )
    }?;
    // The interface draws in sRGB.
    let rep = rep.bitmapImageRepByRetaggingWithColorSpace(&NSColorSpace::sRGBColorSpace())?;
    let context = NSGraphicsContext::graphicsContextWithBitmapImageRep(&rep)?;
    let whole = NSRect::new(
        NSPoint::new(0.0, 0.0),
        NSSize::new(width as f64, height as f64),
    );
    // Each thread has its own current context.
    NSGraphicsContext::saveGraphicsState_class();
    NSGraphicsContext::setCurrentContext(Some(&context));
    image.drawInRect_fromRect_operation_fraction(
        whole,
        NSRect::ZERO,
        NSCompositingOperation::Copy,
        1.0,
    );
    context.flushGraphics();
    NSGraphicsContext::restoreGraphicsState_class();
    let data = rep.bitmapData();
    if data.is_null() || rep.bytesPerRow() != row as isize {
        return None;
    }
    // SAFETY: the buffer has `height` rows of this length and lives as long as `rep`.
    let mut pixels = unsafe { std::slice::from_raw_parts(data, row * height) }.to_vec();
    plain_colors(&mut pixels);
    Some(Picture {
        width,
        height,
        pixels,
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
#[allow(clippy::disallowed_methods)]
mod tests {
    use super::*;
    use std::fs;

    const LIST: PictureSize = PictureSize {
        icon: 22,
        preview: (24, 20),
    };
    const ICON: usize = 44;

    #[test]
    fn each_app_has_its_own_icon() {
        let icon = |name| app_icon(&Path::new("/System/Applications").join(name), LIST).unwrap();
        let (calculator, calendar) = (icon("Calculator.app"), icon("Calendar.app"));
        assert_eq!((calculator.width, calculator.height), (ICON, ICON));
        assert_eq!(calculator.pixels.len(), ICON * ICON * 4);
        assert_ne!(calculator.pixels, calendar.pixels);
        // The corners are empty and the middle isn't.
        assert_eq!(calculator.pixels[3], 0);
        let middle = (ICON / 2 * ICON + ICON / 2) * 4;
        assert_eq!(calculator.pixels[middle + 3], 255);
    }

    /// An image without compression: 24 bits for each pixel, all in one color.
    fn bitmap(width: u32, height: u32, [r, g, b]: [u8; 3]) -> Vec<u8> {
        let row = (width * 3).next_multiple_of(4);
        let mut file = b"BM".to_vec();
        for number in [54 + row * height, 0, 54, 40, width, height, 1 | 24 << 16] {
            file.extend(number.to_le_bytes());
        }
        file.extend([0; 24]);
        for _ in 0..height {
            let mut line = [b, g, r].repeat(width as usize);
            line.resize(row as usize, 0);
            file.extend(line);
        }
        file
    }

    #[test]
    fn a_preview_keeps_the_shape_and_colors() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("wide.bmp");
        fs::write(&file, bitmap(400, 200, [200, 40, 10])).unwrap();
        let made = preview(&file, LIST).unwrap().unwrap();
        assert_eq!((made.width, made.height), (48, 24));
        let middle = &made.pixels[(12 * 48 + 24) * 4..][..4];
        for (found, expected) in middle.iter().zip([200, 40, 10, 255]) {
            assert!(found.abs_diff(expected) <= 6, "{middle:?}");
        }
        let bytes = made.into_bytes();
        assert_eq!(bytes[..8], [48, 0, 0, 0, 24, 0, 0, 0]);
        assert_eq!(bytes.len(), 8 + 48 * 24 * 4);

        let large = preview(&file, PictureSize::new(Some(112)))
            .unwrap()
            .unwrap();
        assert_eq!((large.width, large.height), (224, 112));
    }

    #[test]
    fn a_damaged_or_missing_file_has_no_preview() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["fake.jpg", "fake.pdf"] {
            fs::write(dir.path().join(name), "not a picture").unwrap();
        }
        for name in ["fake.jpg", "fake.pdf", "missing.jpg"] {
            assert!(
                preview(&dir.path().join(name), LIST).unwrap().is_none(),
                "{name}"
            );
        }
    }

    #[test]
    fn pictures_have_reasonable_sizes() {
        assert_eq!(PictureSize::new(None), LIST);
        let size = |width| PictureSize::new(Some(width));
        assert_eq!(size(112).preview, (112, 90));
        assert_eq!(size(112).icon, 86);
        assert_eq!((size(0), size(u32::MAX)), (size(64), size(224)));
    }

    #[test]
    fn half_transparent_colors_get_their_full_value_back() {
        let mut pixels = [64, 128, 0, 128, 9, 9, 9, 255, 0, 0, 0, 0];
        plain_colors(&mut pixels);
        assert_eq!(pixels, [128, 255, 0, 128, 9, 9, 9, 255, 0, 0, 0, 0]);
    }
}
