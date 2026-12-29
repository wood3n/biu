import { lazy, Suspense, type ReactNode } from "react";
import type { RouteObject } from "react-router";

import NotFound from "./pages/not-found";

// 页面按路由拆包：主窗口首屏只解析当前页面，mini 播放器与桌面歌词窗口不再加载主界面代码
const Layout = lazy(() => import("./layout"));
const DesktopLyrics = lazy(() => import("./pages/desktop-lyrics"));
const DownloadList = lazy(() => import("./pages/download-list"));
const DynamicFeed = lazy(() => import("./pages/dynamic-feed"));
const EmptyPage = lazy(() => import("./pages/empty"));
const FollowList = lazy(() => import("./pages/follow-list"));
const History = lazy(() => import("./pages/history"));
const Later = lazy(() => import("./pages/later"));
const LocalMusicPage = lazy(() => import("./pages/local-music"));
const MiniPlayer = lazy(() => import("./pages/mini-player"));
const MusicRecommend = lazy(() => import("./pages/music-recommend"));
const Search = lazy(() => import("./pages/search"));
const Settings = lazy(() => import("./pages/settings"));
const UserProfile = lazy(() => import("./pages/user-profile"));
const Folder = lazy(() => import("./pages/video-collection"));

const withSuspense = (node: ReactNode) => <Suspense fallback={null}>{node}</Suspense>;

const routes: RouteObject[] = [
  {
    path: "/",
    element: withSuspense(<Layout />),
    children: [
      {
        index: true,
        element: <MusicRecommend />,
      },
      {
        path: "later",
        element: <Later />,
      },
      {
        path: "history",
        element: <History />,
      },
      {
        path: "follow",
        element: <FollowList />,
      },
      {
        path: "collection/:id",
        element: <Folder />,
      },
      {
        path: "user/:id",
        element: <UserProfile />,
      },
      {
        path: "settings",
        element: <Settings />,
      },
      {
        path: "download-list",
        element: <DownloadList />,
      },
      {
        path: "dynamic-feed",
        element: <DynamicFeed />,
      },
      {
        path: "local-music",
        element: <LocalMusicPage />,
      },
      {
        path: "search",
        element: <Search />,
      },
      {
        path: "empty",
        element: <EmptyPage />,
      },
    ],
  },
  {
    path: "mini-player",
    element: withSuspense(<MiniPlayer />),
  },
  {
    path: "desktop-lyrics",
    element: withSuspense(<DesktopLyrics />),
  },
  {
    path: "*",
    element: <NotFound />,
  },
];

export default routes;
