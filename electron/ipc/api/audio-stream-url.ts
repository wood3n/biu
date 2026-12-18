import got from "got";

import type { AudioStreamUrlResponse } from "./types";

import { getCookieString } from "../../network/cookie";
import { UserAgent } from "../../network/user-agent";
import { getUserInfoSnapshot } from "../../store";

export const getAudioWebStreamUrl = async (songid: string | number) => {
  const cookie = await getCookieString();
  const { mid: storedMid, vipStatus: storedVipStatus } = getUserInfoSnapshot();
  const mid = storedMid || "";
  const vipStatus = storedVipStatus || 2;

  const response = await got.get("https://api.bilibili.com/audio/music-service-c/url", {
    searchParams: {
      mid: mid,
      songid,
      quality: vipStatus ? 3 : 2,
      privilege: 2,
      platform: "web",
    },
    headers: {
      Cookie: cookie,
      Referer: "https://www.bilibili.com/",
      Origin: "https://www.bilibili.com",
      "User-Agent": UserAgent,
    },
    responseType: "json",
  });

  return response.body as AudioStreamUrlResponse;
};
