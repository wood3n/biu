import React from "react";

import {
  RiForward5Fill,
  RiPauseCircleFill,
  RiPlayCircleFill,
  RiReplay5Fill,
  RiSkipBackFill,
  RiSkipForwardFill,
} from "@remixicon/react";

import { SEEK_STEP } from "@/common/constants/audio";
import IconButton from "@/components/icon-button";
import { selectListLength, usePlayList } from "@/store/play-list";

const MusicPlayControl = () => {
  const prev = usePlayList(state => state.prev);
  const next = usePlayList(state => state.next);
  const listLength = usePlayList(selectListLength);
  const togglePlay = usePlayList(state => state.togglePlay);
  const isPlaying = usePlayList(state => state.isPlaying);
  const seekBy = usePlayList(state => state.seekBy);

  const isEmptyPlayList = listLength === 0;
  const isSingle = listLength === 1;

  return (
    <div className="flex items-center justify-center space-x-5">
      <IconButton radius="md" tooltip="后退 5 秒" onPress={() => seekBy(-SEEK_STEP)} isDisabled={isEmptyPlayList}>
        <RiReplay5Fill size={20} />
      </IconButton>
      <IconButton radius="md" onPress={prev} isDisabled={isEmptyPlayList || isSingle}>
        <RiSkipBackFill size={22} />
      </IconButton>
      <IconButton isDisabled={isEmptyPlayList} radius="full" onPress={togglePlay} className="size-12 min-w-12">
        {isPlaying ? <RiPauseCircleFill size={48} /> : <RiPlayCircleFill size={48} />}
      </IconButton>
      <IconButton radius="md" onPress={next} isDisabled={isEmptyPlayList || isSingle}>
        <RiSkipForwardFill size={22} />
      </IconButton>
      <IconButton radius="md" tooltip="快进 5 秒" onPress={() => seekBy(SEEK_STEP)} isDisabled={isEmptyPlayList}>
        <RiForward5Fill size={20} />
      </IconButton>
    </div>
  );
};

export default MusicPlayControl;
