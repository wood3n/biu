import got, { HTTPError } from "got";

export function getLyricsByLrclib(params: SearchSongByLrclibParams) {
  return got
    .get("https://lrclib.net/api/search", {
      searchParams: {
        ...params,
      },
      timeout: { request: 10000 },
      retry: { limit: 3 },
    })
    .json<SearchSongByLrclibResponse[]>();
}

/**
 * LrcLib 精确查询：歌名+歌手+专辑+时长（秒，LrcLib 内部容差 ±2s）。
 * 未收录时接口返回 404，此处转成 null。
 */
export async function getLyricsByLrclibExact(params: GetLyricsByLrclibParams) {
  try {
    return await got
      .get("https://lrclib.net/api/get", {
        searchParams: {
          track_name: params.track_name,
          artist_name: params.artist_name,
          album_name: params.album_name,
          duration: Math.round(params.duration),
        },
        timeout: { request: 10000 },
        retry: { limit: 2 },
      })
      .json<SearchSongByLrclibResponse>();
  } catch (err) {
    if (err instanceof HTTPError && err.response.statusCode === 404) return null;
    throw err;
  }
}
