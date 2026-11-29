import log from "electron-log";
import got from "got";
import crypto from "node:crypto";

import { UserAgent } from "../../network/user-agent";

const headers = {
  Referer: "https://music.163.com/",
  origin: "https://music.163.com",
  "user-agent": UserAgent,
};

export function getSongByNetease(params: SearchSongByNeteaseParams) {
  return got
    .get("https://interface.music.163.com/api/search/get", {
      searchParams: {
        ...params,
      },
      timeout: { request: 10000 },
      retry: { limit: 3 },
      headers,
    })
    .json<SearchSongByNeteaseResponse>();
}

/** eapi 请求加密所用的固定密钥与分隔符（网易云客户端协议） */
const EAPI_KEY = "e82ckenh8dichen8";
const EAPI_SEPARATOR = "-36cd479b6b5-";

function encryptEapi(path: string, data: object) {
  const text = JSON.stringify(data);
  const digest = crypto.createHash("md5").update(`nobody${path}use${text}md5forencrypt`).digest("hex");
  const cipher = crypto.createCipheriv("aes-128-ecb", Buffer.from(EAPI_KEY), null);
  const message = `${path}${EAPI_SEPARATOR}${text}${EAPI_SEPARATOR}${digest}`;
  return Buffer.concat([cipher.update(message, "utf8"), cipher.final()])
    .toString("hex")
    .toUpperCase();
}

/** 新版歌词接口：额外返回逐字歌词 yrc 及其对齐翻译 ytlrc，需走 eapi 加密 */
function getLyricsByNeteaseV1(params: GetLyricsByNeteaseParams) {
  const path = "/api/song/lyric/v1";
  const data = {
    id: String(params.id),
    cp: "false",
    tv: "0",
    lv: "0",
    rv: "0",
    kv: "0",
    yv: "0",
    ytv: "0",
    yrv: "0",
    header: { os: "pc", appver: "3.0.0" },
  };
  return got
    .post(`https://interface3.music.163.com/eapi/song/lyric/v1`, {
      form: { params: encryptEapi(path, data) },
      timeout: { request: 10000 },
      headers: { ...headers, Cookie: "os=pc; appver=3.0.0" },
    })
    .json<GetLyricsByNeteaseResponse>();
}

function getLyricsByNeteaseLegacy(params: GetLyricsByNeteaseParams) {
  return got
    .get("https://interface.music.163.com/api/song/lyric", {
      searchParams: {
        ...params,
        tv: -1,
        lv: -1,
        rv: -1,
        kv: -1,
        _nmclfl: 1,
      },
      timeout: { request: 10000 },
      retry: { limit: 3 },
      headers,
    })
    .json<GetLyricsByNeteaseResponse>();
}

/** 优先新版接口（含逐字歌词），失败或无歌词时回退旧接口 */
export async function getLyricsByNetease(params: GetLyricsByNeteaseParams) {
  try {
    const res = await getLyricsByNeteaseV1(params);
    if (res?.lrc?.lyric || res?.yrc?.lyric) return res;
  } catch (err) {
    log.warn("[lyrics] netease lyric v1 failed, fallback to legacy:", err);
  }
  return getLyricsByNeteaseLegacy(params);
}
