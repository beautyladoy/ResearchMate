"""Run PDFium in a short-lived child. The index and the UI never share its native state."""
import struct
import sys
import zlib


def png_chunk(kind, payload):
    return (struct.pack(">I", len(payload)) + kind + payload
            + struct.pack(">I", zlib.crc32(kind + payload)))


def render(page):
    import pypdfium2.raw as pdfium
    scale = 1800 / max(page.get_size())
    bitmap = page.render(scale=scale, rev_byteorder=True, force_bitmap_format=pdfium.FPDFBitmap_BGR)
    try:
        if bitmap.mode != "RGB" or not (0 < bitmap.width <= 1801 and 0 < bitmap.height <= 1801):
            raise ValueError("Invalid bitmap")
        raw = memoryview(bitmap.buffer).cast("B")
        rows = b"".join(b"\0" + raw[i*bitmap.stride:i*bitmap.stride+bitmap.width*3]
                        for i in range(bitmap.height))
        header = struct.pack(">2I5B", bitmap.width, bitmap.height, 8, 2, 0, 0, 0)
        return (b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", header)
                + png_chunk(b"IDAT", zlib.compress(rows, 4)) + png_chunk(b"IEND", b""))
    finally:
        bitmap.close()


def read(path, mode, first, last):
    import pypdfium2
    out = sys.stdout.buffer
    with pypdfium2.PdfDocument(path) as pdf:
        if not 1 <= first <= len(pdf):
            raise ValueError("Page out of range")
        total = 0
        for i in range(first-1, min(last, len(pdf))):
            page = pdf[i]
            try:
                if mode == "image":
                    out.write(render(page))
                    return
                text = page.get_textpage()
                try:
                    block = text.get_text_bounded().replace("\f", " ").encode("utf-8") + b"\f"
                finally:
                    text.close()
                total += len(block)
                if total > 32 * 1024 * 1024:
                    raise ValueError("Document too large")
                out.write(block)
            finally:
                page.close()


if __name__ == "__main__":
    read(sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]))
