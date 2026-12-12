// Inspect supported raster headers before giving data to a browser image decoder.
const PreviewRaster = (() => {
  const maxPixels = 4_000_000;
  const maxTotalPixels = 16_000_000;
  const mime = /^image\/(?:png|jpeg|gif|webp)$/;

  function pixels(bytes, type) {
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = (offset, little = false) => data.getUint16(offset, little);
    const u32 = (offset, little = false) => data.getUint32(offset, little);
    const tag = (offset) => u32(offset);
    const area = (width, height) => {
      if (!width || !height || width * height > maxPixels) throw new Error("Image exceeds the preview pixel limit.");
      return width * height;
    };
    const invalid = () => { throw new Error("Invalid or unsupported raster image."); };
    const animated = () => { throw new Error("Animated images are not supported in the preview."); };

    try {
      if (type === "image/png" && tag(0) === 0x89504e47 && tag(4) === 0x0d0a1a0a &&
          u32(8) === 13 && tag(12) === 0x49484452) {
        const size = area(u32(16), u32(20));
        for (let offset = 33; offset + 12 <= bytes.length;) {
          const length = u32(offset);
          const kind = tag(offset + 4);
          offset += length + 12;
          if (offset > bytes.length) break;
          if ([0x6163544c, 0x6663544c, 0x66644154].includes(kind)) animated();
          if (kind === 0x49454e44 && length === 0) return size;
          if (kind === 0x49484452) break;
        }
      }

      if (type === "image/jpeg" && u16(0) === 0xffd8) {
        let size;
        let scan = false;
        for (let offset = 2; offset < bytes.length;) {
          if (bytes[offset++] !== 0xff) {
            if (scan) continue;
            break;
          }
          while (bytes[offset] === 0xff) offset++;
          const marker = bytes[offset++];
          if (scan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
          if (marker === 0xd9 && size && scan) return size;
          if (marker === 0xdc) break;
          const length = u16(offset);
          if (length < 2 || offset + length > bytes.length) break;
          if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
            if (size || length < 8 || ![0xc0, 0xc1, 0xc2].includes(marker)) break;
            size = area(u16(offset + 5), u16(offset + 3));
          }
          if (marker === 0xda) scan = true;
          offset += length;
        }
      }

      if (type === "image/gif" && tag(0) === 0x47494638 && [0x3761, 0x3961].includes(u16(4))) {
        const size = area(u16(6, true), u16(8, true));
        const palette = (packed) => packed & 128 ? 3 * (2 << (packed & 7)) : 0;
        let frame = false;
        for (let offset = 13 + palette(bytes[10]); offset < bytes.length;) {
          const kind = bytes[offset++];
          if (kind === 0x3b && frame) return size;
          if (kind === 0x2c) {
            if (frame) animated();
            if (offset + 9 > bytes.length) break;
            const width = u16(offset + 4, true);
            const height = u16(offset + 6, true);
            area(width, height);
            if (u16(offset, true) + width > u16(6, true) || u16(offset + 2, true) + height > u16(8, true)) break;
            frame = true;
            offset += 10 + palette(bytes[offset + 8]);
          } else if (kind === 0x21) {
            offset++;
          } else {
            break;
          }
          while (offset < bytes.length && bytes[offset] > 0) offset += bytes[offset] + 1;
          if (bytes[offset++] !== 0) break;
        }
      }

      if (type === "image/webp" && tag(0) === 0x52494646 && tag(8) === 0x57454250) {
        const end = u32(4, true) + 8;
        const u24 = (offset) => bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
        let canvas;
        let frame;
        let offset = 12;
        if (end > bytes.length) invalid();
        while (offset + 8 <= end) {
          const kind = tag(offset);
          const length = u32(offset + 4, true);
          const start = offset + 8;
          offset = start + length + (length & 1);
          if (offset > end) invalid();
          if (kind === 0x414e494d || kind === 0x414e4d46) animated();
          if (kind === 0x56503858) {
            if (length !== 10 || canvas) invalid();
            if (bytes[start] & 2) animated();
            canvas = area(u24(start + 4) + 1, u24(start + 7) + 1);
          } else if (kind === 0x56503820) {
            if (frame || length < 10 || u24(start + 3) !== 0x2a019d) invalid();
            frame = area(u16(start + 6, true) & 0x3fff, u16(start + 8, true) & 0x3fff);
          } else if (kind === 0x5650384c) {
            if (frame || length < 5 || bytes[start] !== 0x2f) invalid();
            const bits = u32(start + 1, true);
            frame = area((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
          }
        }
        if (offset === end && frame && (!canvas || canvas === frame)) return frame;
      }
    } catch (error) {
      if (error instanceof RangeError) invalid();
      throw error;
    }
    return invalid();
  }

  return { mime, pixels, maxPixels, maxTotalPixels };
})();
