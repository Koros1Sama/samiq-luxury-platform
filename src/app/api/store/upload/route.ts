import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import {
  verifyAdminAuth,
  checkRateLimit,
  getClientIp,
} from '@/core/security/guard';

const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);
// Cap at 1.8MB so base64 fallback data URLs (~2.4MB) always fit safely under MAX_IMAGE_DATA_URL_LEN (2.5MB)
const MAX_FILE_SIZE_BYTES = Math.floor(1.8 * 1024 * 1024);

function detectImageTypeFromMagicBytes(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: '.png' };
  }
  // GIF: 47 49 46 38 (GIF87a / GIF89a)
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return { mime: 'image/gif', ext: '.gif' };
  }
  // WEBP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }
  return null;
}

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req);
    if (!checkRateLimit(`upload:${ip}`, 20, 300_000)) {
      return NextResponse.json(
        { success: false, message: 'تجاوزت الحد المسموح من عمليات الرفع، يرجى الانتظار' },
        { status: 429 }
      );
    }

    const auth = verifyAdminAuth(req);
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, message: 'غير مصرح لك برفع ملفات' },
        { status: 401 }
      );
    }

    const contentType = req.headers.get('content-type') || '';
    const uploadedUrls: string[] = [];

    // Ensure upload directory exists
    const uploadsDir = path.join(process.cwd(), 'public', 'media', 'uploads');
    let canWriteToDisk = true;
    try {
      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }
    } catch {
      canWriteToDisk = false;
    }

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const files: File[] = [];

      for (const entry of formData.values()) {
        if (entry instanceof File && entry.size > 0) {
          if (entry.size > MAX_FILE_SIZE_BYTES) {
            return NextResponse.json(
              { success: false, message: 'حجم الصورة يتجاوز الحد الأقصى (1.8 ميجابايت)' },
              { status: 400 }
            );
          }
          files.push(entry);
        }
      }

      for (let idx = 0; idx < files.length; idx++) {
        const file = files[idx];
        const rawName = file.name || 'image.jpg';
        const rawExt = path.extname(rawName).toLowerCase() || '.jpg';

        if (!ALLOWED_EXTENSIONS.has(rawExt)) {
          return NextResponse.json(
            { success: false, message: 'نوع الملف غير مدعوم. الصيغ المسموحة: JPG, PNG, WEBP, GIF' },
            { status: 400 }
          );
        }

        const arrayBuffer = await file.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const detected = detectImageTypeFromMagicBytes(buffer);
        if (!detected || !ALLOWED_MIME_TYPES.has(detected.mime)) {
          return NextResponse.json(
            { success: false, message: 'محتوى الملف لا يطابق صورة صالحة (JPG, PNG, WEBP, GIF)' },
            { status: 400 }
          );
        }

        const fileName = `img-${Date.now()}-${idx}${detected.ext}`;
        const filePath = path.join(uploadsDir, fileName);

        if (canWriteToDisk) {
          try {
            fs.writeFileSync(filePath, buffer);
            uploadedUrls.push(`/media/uploads/${fileName}`);
          } catch {
            const base64 = buffer.toString('base64');
            uploadedUrls.push(`data:${detected.mime};base64,${base64}`);
          }
        } else {
          const base64 = buffer.toString('base64');
          uploadedUrls.push(`data:${detected.mime};base64,${base64}`);
        }
      }
    } else {
      // JSON body with data URLs
      const body = await req.json();
      const filesList = Array.isArray(body.files) ? body.files : [];

      for (let idx = 0; idx < filesList.length; idx++) {
        const item = filesList[idx];
        const dataUrl = typeof item === 'string' ? item : item.dataUrl;

        if (!dataUrl || typeof dataUrl !== 'string') continue;

        const match = dataUrl.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
        if (match) {
          const mime = match[1].toLowerCase();
          if (!ALLOWED_MIME_TYPES.has(mime)) {
            continue;
          }

          const base64Data = match[2];
          const buffer = Buffer.from(base64Data, 'base64');

          if (buffer.length > MAX_FILE_SIZE_BYTES) {
            continue;
          }

          const detected = detectImageTypeFromMagicBytes(buffer);
          if (!detected || !ALLOWED_MIME_TYPES.has(detected.mime)) {
            continue;
          }

          const normalizedDataUrl = `data:${detected.mime};base64,${buffer.toString('base64')}`;

          if (canWriteToDisk) {
            const fileName = `img-${Date.now()}-${idx}${detected.ext}`;
            const filePath = path.join(uploadsDir, fileName);
            try {
              fs.writeFileSync(filePath, buffer);
              uploadedUrls.push(`/media/uploads/${fileName}`);
            } catch {
              uploadedUrls.push(normalizedDataUrl);
            }
          } else {
            uploadedUrls.push(normalizedDataUrl);
          }
        }
      }
    }

    return NextResponse.json({
      success: true,
      count: uploadedUrls.length,
      urls: uploadedUrls,
    });
  } catch (error) {
    console.error('Upload error:', error);
    return NextResponse.json(
      { success: false, message: 'فشل رفع الصور' },
      { status: 500 }
    );
  }
}
