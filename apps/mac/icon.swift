import AppKit

// Desenha o ícone nos tamanhos do macOS. Uso: icon <pasta.iconset>
let folder = CommandLine.arguments[1]
func color(_ hex: Int) -> NSColor {
  NSColor(srgbRed: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: 1)
}
for size in [16, 32, 128, 256, 512] {
  for scale in [1, 2] {
    let px = size * scale
    let bitmap = NSBitmapImageRep(
      bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true,
      isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
    let transform = NSAffineTransform()
    transform.scale(by: CGFloat(px) / 1024) // desenho em 1024 × 1024
    transform.concat()
    color(0x2B2A26).setFill()
    NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 185, yRadius: 185).fill()
    for (i, bar) in [(200, 0xFBFAF6), (320, 0xFBFAF6), (460, 0x4CAF7A)].enumerated() {
      color(bar.1).setFill()
      NSBezierPath(roundedRect: NSRect(x: 262 + i * 180, y: 282, width: 140, height: bar.0), xRadius: 36, yRadius: 36).fill()
    }
    NSGraphicsContext.restoreGraphicsState()
    let name = "icon_\(size)x\(size)\(scale == 2 ? "@2x" : "").png"
    try! bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: folder).appendingPathComponent(name))
  }
}
