interface SearchSongByNeteaseParams {
  s: string;
  type: number;
  limit: number;
  offset: number;
}

interface SearchSongByNeteaseResponse {
  result?: {
    songs?: NeteaseSong[];
    hasMore?: boolean;
    songCount?: number;
  };
  code?: number;
  trp?: {
    rules?: string[];
  };
}

interface NeteaseSong {
  id?: number;
  name?: string;
  alias?: string[];
  artists?: NeteaseArtist[];
  album?: NeteaseAlbum;
  duration?: number;
  fee?: number;
  rtype?: number;
  ftype?: number;
  copyrightId?: number;
  transNames?: string[];
  mvid?: number;
  mark?: number;
  status?: number;
}

interface NeteaseAlbum {
  id?: number;
  name?: string;
  publishTime?: number;
  size?: number;
  picId?: number;
  artist?: NeteaseArtist;
  copyrightId?: number;
  alia?: string[];
  mark?: number;
  status?: number;
  transNames?: string[];
}

interface NeteaseArtist {
  id?: number;
  name?: string;
  alias?: string[];
  img1v1Url?: string;
  picId?: number;
  musicSize?: number;
  albumSize?: number;
  img1v1?: number;
}

interface GetLyricsByNeteaseParams {
  id: number;
}

interface GetLyricsByNeteaseResponse {
  sgc?: boolean;
  sfy?: boolean;
  qfy?: boolean;
  transUser?: NeteaseUser;
  lyricUser?: NeteaseUser;
  /** 歌词原文 */
  lrc?: NeteaseKlyric;
  klyric?: NeteaseKlyric;
  /** 翻译歌词 */
  tlyric?: NeteaseKlyric;
  /** 歌词发音，一些日语等歌曲会有 */
  romalrc?: NeteaseKlyric;
  /** 逐字歌词：`[行开始,行时长](字开始,字时长,0)字...`，仅部分歌曲提供 */
  yrc?: NeteaseKlyric;
  /** 与 yrc 时间对齐的翻译歌词（LRC） */
  ytlrc?: NeteaseKlyric;
  code?: number;
}

interface NeteaseKlyric {
  version?: number;
  lyric?: string;
}

interface NeteaseUser {
  id?: number;
  status?: number;
  demand?: number;
  userid?: number;
  nickname?: string;
  uptime?: number;
}

interface SearchSongByLrclibParams {
  /** 自由关键词；与 track_name 至少给一个 */
  q?: string;
  track_name?: string;
  artist_name?: string;
  album_name?: string;
}

interface GetLyricsByLrclibParams {
  track_name: string;
  artist_name: string;
  album_name: string;
  /** 秒 */
  duration: number;
}

interface SearchSongByLrclibResponse {
  id?: number;
  name?: string;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  /** 歌词文本 */
  plainLyrics?: null | string;
  /** 歌词时间同步文本 */
  syncedLyrics?: null | string;
}

interface LyricsPreference {
  fontSize: number;
  offsetMs: number;
  showTranslation: boolean;
}

interface LyricWord {
  /** 开始时间（毫秒） */
  time: number;
  /** 持续时长（毫秒） */
  duration: number;
  text: string;
}

interface LyricLine {
  time: number;
  text: string;
  /** 逐字时间（Enhanced LRC / 网易云 yrc），各字 text 拼接等于整行 text */
  words?: LyricWord[];
}

interface MusicLyrics {
  fontSize?: number;
  offset?: number;
  lyrics?: string;
  tLyrics?: string;
}
