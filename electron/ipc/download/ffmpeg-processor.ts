import fs from "node:fs";
import path from "node:path";

import { fixFfmpegPath } from "../../utils";

interface ConvertOptions {
  outputFileType: MediaDownloadOutputFileType;
  /** 有些视频可能没有音频 */
  audioTempPath?: string;
  videoTempPath?: string;
  outputPath: string;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

const getAvailableOutputPath = (outputPath: string) => {
  if (!fs.existsSync(outputPath)) return outputPath;

  const parsed = path.parse(outputPath);
  const name = parsed.ext ? parsed.name : parsed.base;
  const ext = parsed.ext;

  for (let i = 1; i < 10000; i += 1) {
    const next = path.join(parsed.dir, `${name} (${i})${ext}`);
    if (!fs.existsSync(next)) return next;
  }

  throw new Error("Cannot find available output path");
};

export const convert = async ({
  audioTempPath,
  videoTempPath,
  outputPath,
  outputFileType,
  onProgress,
  signal,
}: ConvertOptions): Promise<string> => {
  const { default: ffmpeg } = await import("fluent-ffmpeg");
  fixFfmpegPath(ffmpeg);
  const finalOutputPath = getAvailableOutputPath(outputPath);
  return new Promise((resolve, reject) => {
    const command = ffmpeg();

    if (signal?.aborted) {
      return reject(new Error("Aborted"));
    }

    if (outputFileType === "video") {
      if (!videoTempPath) {
        return reject(new Error("Video conversion requires video temp path"));
      }

      command.input(videoTempPath);

      if (audioTempPath) {
        // ffmpeg -i video -i audio -c:v copy -c:a copy -shortest output
        command.input(audioTempPath);
        command.outputOptions(["-c:v copy", "-c:a copy", "-shortest"]);
      } else {
        // ffmpeg -i video -c:v copy output
        command.outputOptions(["-c:v copy"]);
      }
    } else {
      if (!audioTempPath) {
        return reject(new Error("Audio conversion requires audio temp path"));
      }
      // ffmpeg -i audio -c:a copy output
      command.input(audioTempPath);
      command.outputOptions(["-c:a copy"]);
    }

    const onAbort = () => {
      command.kill("SIGKILL");
      reject(new Error("Aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    // 进程结束后移除监听，避免同一 signal 上累积已失效的闭包
    const cleanup = () => signal?.removeEventListener("abort", onAbort);

    command.on("progress", progress => {
      if (onProgress && progress.percent) {
        onProgress(Math.round(progress.percent));
      }
    });

    command.on("error", err => {
      cleanup();
      reject(err);
    });

    command.on("end", () => {
      cleanup();
      resolve(finalOutputPath);
    });

    // Save to output path
    command.save(finalOutputPath);
  });
};
