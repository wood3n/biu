import type { File as TagFile } from "node-taglib-sharp";

import { nativeImage } from "electron";
import log from "electron-log";
import got from "got";

/** node-taglib-sharp 体积较大，按需加载，避免拖慢主进程启动 */
export const loadTaglib = () => import("node-taglib-sharp");

/** 内嵌封面最长边超过该值时缩小后再返回，避免超大图片以 base64 传给渲染端并被持久化 */
const MAX_COVER_EDGE = 1024;

function shrinkCover(data: Uint8Array, mime: string): { mime: string; base64: string } {
  try {
    const image = nativeImage.createFromBuffer(Buffer.from(data));
    if (!image.isEmpty()) {
      const { width, height } = image.getSize();
      if (Math.max(width, height) > MAX_COVER_EDGE) {
        const resized =
          width >= height ? image.resize({ width: MAX_COVER_EDGE }) : image.resize({ height: MAX_COVER_EDGE });
        return { mime: "image/jpeg", base64: resized.toJPEG(90).toString("base64") };
      }
    }
  } catch (err) {
    log.warn("[local-music] shrink cover error:", err);
  }
  return { mime, base64: Buffer.from(data).toString("base64") };
}

/** 下载封面图到内存 Buffer，失败返回 undefined（不应阻断下载主流程） */
export async function fetchCover(
  url: string | undefined,
  headers: Record<string, string>,
): Promise<Buffer | undefined> {
  if (!url) return undefined;
  try {
    const res = await got(url, {
      headers,
      timeout: { request: 10000 },
      retry: { limit: 2 },
      responseType: "buffer",
    });
    return res.body;
  } catch (err) {
    log.warn("[download] fetch cover error:", url, err);
    return undefined;
  }
}

/** 读取音频文件内嵌封面，返回 { mime, base64 }；无图或失败返回 null */
export async function readAudioCover(filePath: string): Promise<{ mime: string; base64: string } | null> {
  let file: TagFile | undefined;
  try {
    const { File } = await loadTaglib();
    file = File.createFromPath(filePath);
    const pic = file.tag.pictures?.[0];
    if (!pic) return null;
    return shrinkCover(pic.data.toByteArray(), pic.mimeType || "image/jpeg");
  } catch (err) {
    log.warn("[local-music] read audio cover error:", filePath, err);
    return null;
  } finally {
    file?.dispose();
  }
}

/** 将 artist / 封面写入音频文件标签（m4a/mp3/flac）。失败只告警，不抛错 */
export async function writeAudioTags(filePath: string, tags: { artist?: string; coverBuffer?: Buffer }): Promise<void> {
  if (!tags.artist && !tags.coverBuffer) return;
  let file: TagFile | undefined;
  try {
    const { ByteVector, File, Picture, PictureType } = await loadTaglib();
    file = File.createFromPath(filePath);
    if (tags.artist) {
      // node-taglib-sharp 用 performers 数组表示 artist
      file.tag.performers = [tags.artist];
    }
    if (tags.coverBuffer) {
      const pic = Picture.fromData(ByteVector.fromByteArray(tags.coverBuffer));
      pic.type = PictureType.FrontCover;
      file.tag.pictures = [pic];
    }
    file.save();
  } catch (err) {
    log.warn("[download] write audio tags error:", filePath, err);
  } finally {
    file?.dispose();
  }
}
