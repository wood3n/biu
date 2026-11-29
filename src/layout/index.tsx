import React, { lazy, Suspense, useEffect } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { Outlet, useLocation } from "react-router";

import log from "electron-log/renderer";

import ConfirmModal from "@/components/confirm-modal";
import Fallback from "@/components/error-fallback";
import PlayListDrawer from "@/components/music-playlist-drawer";
import PlayBar from "@/layout/playbar";
import { useUser } from "@/store/user";

import Navbar from "./navbar";
import SideNav from "./side";
import { useDesktopLyricsBridge } from "./use-desktop-lyrics-bridge";

// 弹窗与全屏播放器不影响首屏，拆包后在首屏渲染后异步加载
const FavoritesSelectModal = lazy(() => import("@/components/favorites-select-modal"));
const FullScreenPlayer = lazy(() => import("@/components/full-screen-player"));
const ReleaseNoteModal = lazy(() => import("@/components/release-note-modal"));
const VideoPagesDownloadSelectModal = lazy(() => import("@/components/video-pages-download-select-modal"));

const Layout = () => {
  const updateUser = useUser(state => state.updateUser);
  const location = useLocation();

  useDesktopLyricsBridge();

  useEffect(() => {
    updateUser();
  }, []);

  return (
    <ErrorBoundary
      FallbackComponent={Fallback}
      resetKeys={[location.pathname]}
      onError={(error, info) => {
        log.error("[ErrorBoundary]", error, info);
      }}
    >
      <div className="flex h-full flex-col">
        <div className="flex min-h-0 w-full flex-1">
          <SideNav />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="h-16 flex-none">
              <Navbar />
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              <Suspense fallback={null}>
                <Outlet />
              </Suspense>
            </div>
          </div>
        </div>
        <div className="relative z-50 h-[88px] w-full flex-none shadow-2xl">
          <PlayBar />
        </div>
      </div>
      <ConfirmModal />
      <PlayListDrawer />
      <Suspense fallback={null}>
        <FavoritesSelectModal />
        <VideoPagesDownloadSelectModal />
        <ReleaseNoteModal />
        <FullScreenPlayer />
      </Suspense>
    </ErrorBoundary>
  );
};

export default Layout;
