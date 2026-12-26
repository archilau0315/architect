/**
 * 文件夹导入编排：浏览器选中的文件 → 分类 → 图片压缩后打包上传 / 文档逐个解析。
 * 与 KnowledgeScreen 拆开，避免主屏文件继续膨胀。
 */
import { ingestKnowledge, uploadKnowledgeFile, uploadKnowledgeImages } from '../api/studioClient';
import { compressImage } from '../utils/imageCompress';

const DOC_EXT = /\.(pdf|docx|txt|md|markdown|html|htm|json|csv)$/i;
const IMG_EXT = /\.(jpe?g|png|webp|gif)$/i;

export const FOLDER_MAX_FILES = 300;
export const FILE_MAX_BYTES = 100 * 1024 * 1024;
const IMAGE_BATCH = 20;

export type FolderImportResult = {
  docs: number;
  images: number;
  chars: number;
  failed: string[];
  skippedLarge: number;
};

type Options = {
  files: File[];
  projectId?: number | null;
  zh: boolean;
  onNote: (note: string) => void;
};

export async function importFolder({ files, projectId, zh, onNote }: Options): Promise<FolderImportResult> {
  const result: FolderImportResult = { docs: 0, images: 0, chars: 0, failed: [], skippedLarge: 0 };

  const supported = files.filter((f) => DOC_EXT.test(f.name) || IMG_EXT.test(f.name));
  const accepted = supported.slice(0, FOLDER_MAX_FILES);
  if (supported.length > FOLDER_MAX_FILES) {
    result.failed.push(zh ? `超过 ${FOLDER_MAX_FILES} 个文件，其余已跳过` : `More than ${FOLDER_MAX_FILES} files; extras skipped`);
  }

  const images = accepted.filter((f) => IMG_EXT.test(f.name));
  const docs = accepted.filter((f) => DOC_EXT.test(f.name)).filter((f) => {
    if (f.size > FILE_MAX_BYTES) {
      result.skippedLarge += 1;
      result.failed.push(`${f.name}（${zh ? '超过 100MB' : 'over 100MB'}）`);
      return false;
    }
    return true;
  });

  for (let i = 0; i < docs.length; i += 1) {
    const file = docs[i];
    onNote(zh ? `正在解析 ${i + 1}/${docs.length}：${file.name}…` : `Parsing ${i + 1}/${docs.length}: ${file.name}…`);
    try {
      const r = /\.(pdf|docx)$/i.test(file.name)
        ? await uploadKnowledgeFile(file, projectId)
        : await ingestKnowledge({ name: file.name, content: await file.text(), mime: file.type || undefined, projectId: projectId || undefined });
      if (!r || !r.id) throw new Error(zh ? '导入失败' : 'Import failed');
      result.chars += Number((r as { chars?: number }).chars) || 0;
      result.docs += 1;
    } catch (err: any) {
      result.failed.push(`${file.name}（${err?.message || (zh ? '导入失败' : 'Import failed')}）`);
    }
  }

  const usable = images.filter((f) => {
    if (f.size > FILE_MAX_BYTES) {
      result.skippedLarge += 1;
      result.failed.push(`${f.name}（${zh ? '超过 100MB' : 'over 100MB'}）`);
      return false;
    }
    return true;
  });

  for (let i = 0; i < usable.length; i += IMAGE_BATCH) {
    const batch = usable.slice(i, i + IMAGE_BATCH);
    onNote(zh
      ? `正在压缩并上传图片 ${Math.min(i + batch.length, usable.length)}/${usable.length}…`
      : `Compressing & uploading images ${Math.min(i + batch.length, usable.length)}/${usable.length}…`);
    try {
      const compressed: File[] = [];
      for (const file of batch) compressed.push(await compressImage(file));
      const r = await uploadKnowledgeImages(compressed, projectId);
      if (!r || !r.id) throw new Error(zh ? '上传失败' : 'Upload failed');
      result.images += compressed.length;
    } catch (err: any) {
      result.failed.push(zh
        ? `第 ${i + 1}~${i + batch.length} 张图片（${err?.message || '上传失败'}）`
        : `images ${i + 1}–${i + batch.length} (${err?.message || 'upload failed'})`);
    }
  }

  return result;
}
