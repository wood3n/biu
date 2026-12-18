import { useEffect, useMemo, useState } from "react";

import {
  Button,
  Card,
  CardBody,
  Chip,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  Radio,
  RadioGroup,
  TableRow,
  Tooltip,
} from "@heroui/react";
import { RiDeleteBinLine, RiExternalLinkLine, RiFolderLine, RiRefreshLine } from "@remixicon/react";
import { filesize } from "filesize";

import { formatMillisecond } from "@/common/utils/time";
import { openBiliVideoLink } from "@/common/utils/url";
import Empty from "@/components/empty";
import Image from "@/components/image";
import ScrollContainer from "@/components/scroll-container";
import { useSettings } from "@/store/settings";

import DownloadActions from "./actions";
import DownloadProgress from "./progress";
import { getStatusGroup, StatusGroups } from "./status-desc";

const DownloadList = () => {
  const downloadPath = useSettings(s => s.downloadPath);
  const [downloadList, setDownloadList] = useState<MediaDownloadTask[]>([]);
  const [fileType, setFileType] = useState<string>("all");

  useEffect(() => {
    const initList = async () => {
      const list = await window.electron.getMediaDownloadTaskList();
      if (list.length) {
        setDownloadList(list);
      }
    };

    initList();

    const removeListener = window.electron.syncMediaDownloadTaskList(payload => {
      if (payload?.type === "full") {
        setDownloadList(payload.data as MediaDownloadTask[]);
      } else if (payload?.type === "update") {
        setDownloadList(prev => {
          // 主进程每 500ms 推送一批进度：用 Map 查找，避免 O(n·m)
          const updateMap = new Map(payload.data.map(t => [t.id, t]));
          let changed = false;
          const next = prev.map(item => {
            const updateTask = updateMap.get(item.id);
            if (!updateTask) return item;
            changed = true;
            return { ...item, ...updateTask };
          });
          return changed ? next : prev;
        });
      }
    });

    return () => {
      removeListener();
    };
  }, []);

  const clearDownloadList = async () => {
    await window.electron.clearMediaDownloadTaskList();
  };

  const retryAllFailed = async () => {
    await window.electron.retryAllFailedMediaDownloadTask();
  };

  const openDownloadDir = async () => {
    await window.electron.openDirectory(downloadPath);
  };

  const getFileQuality = (item: MediaDownloadTask) => {
    if (item.outputFileType === "video") {
      return item.videoResolution
        ? `${item.videoResolution}${item.videoFrameRate ? `@${item.videoFrameRate}` : ""}`
        : "";
    }

    if (item.audioCodecs === "flac") {
      return "flac";
    }

    if (item.audioCodecs?.includes("ec-3")) {
      return "杜比音频";
    }

    if (item.audioBandwidth) {
      return `${Math.round(item.audioBandwidth / 1000)} kbps`;
    }

    return "";
  };

  const renderRow = (item: MediaDownloadTask) => {
    const quality = getFileQuality(item);

    return (
      <TableRow key={item.id}>
        <TableCell className="max-w-[280px] truncate">
          <div className="flex items-center space-x-2">
            <Image
              radius="md"
              src={item.cover}
              params="144w_144h_1c.avif"
              width={48}
              height={48}
              className="mr-2 object-cover"
            />
            <div className="flex min-w-0 flex-1 flex-col items-start space-y-1 overflow-hidden">
              <div
                className="group flex max-w-full min-w-0 cursor-pointer items-center space-x-1 hover:underline"
                onClick={() =>
                  openBiliVideoLink({
                    type: item.sid ? "audio" : "mv",
                    bvid: item.bvid,
                    sid: item.sid,
                  })
                }
              >
                <span className="min-w-0 flex-auto truncate">{item.title}</span>
                <RiExternalLinkLine className="w-0 flex-none group-hover:w-[16px]" />
              </div>
              {Boolean(quality) && (
                <Chip size="sm" radius="sm" variant="flat">
                  {quality}
                </Chip>
              )}
            </div>
          </div>
        </TableCell>
        <TableCell>
          <DownloadProgress data={item} />
        </TableCell>
        <TableCell>{item.totalBytes ? filesize(item.totalBytes) : "-"}</TableCell>
        <TableCell>{item.createdTime ? formatMillisecond(item.createdTime) : "-"}</TableCell>
        <TableCell>
          <DownloadActions data={item} />
        </TableCell>
      </TableRow>
    );
  };

  const filteredList = useMemo(
    () => downloadList.filter(item => fileType === "all" || item.outputFileType === fileType),
    [downloadList, fileType],
  );
  const groupedList = useMemo(() => {
    const groups = new Map<string, MediaDownloadTask[]>();
    for (const item of filteredList) {
      const key = getStatusGroup(item.status);
      const group = groups.get(key);
      if (group) group.push(item);
      else groups.set(key, [item]);
    }
    return groups;
  }, [filteredList]);
  const hasFailed = downloadList.some(item => item.status === "failed");

  return (
    <ScrollContainer enableBackToTop className="h-full w-full px-4">
      <div className="mb-2 flex items-center justify-between">
        <h1 className="flex items-center space-x-1">下载记录</h1>
        <div className="flex items-center space-x-1">
          <Button variant="flat" onPress={openDownloadDir} startContent={<RiFolderLine size={18} />}>
            {downloadPath}
          </Button>
        </div>
      </div>
      <Card radius="md" shadow="sm">
        <CardBody className="space-y-4">
          <div className="flex justify-between">
            <RadioGroup
              orientation="horizontal"
              value={fileType}
              onValueChange={setFileType}
              classNames={{
                wrapper: "gap-4",
              }}
            >
              <Radio value="all">全部</Radio>
              <Radio value="audio">音频</Radio>
              <Radio value="video">视频</Radio>
            </RadioGroup>
            <div className="flex items-center space-x-1">
              {hasFailed && (
                <Button
                  size="sm"
                  variant="flat"
                  color="warning"
                  startContent={<RiRefreshLine size={16} />}
                  onPress={retryAllFailed}
                >
                  重试全部
                </Button>
              )}
              {Boolean(downloadList.length) && (
                <Tooltip content="清空记录" closeDelay={0}>
                  <Button size="sm" isIconOnly onPress={clearDownloadList}>
                    <RiDeleteBinLine size={18} />
                  </Button>
                </Tooltip>
              )}
            </div>
          </div>
          {filteredList.length === 0 ? (
            <Empty />
          ) : (
            StatusGroups.map(group => {
              const groupItems = groupedList.get(group.key);
              if (!groupItems?.length) {
                return null;
              }

              return (
                <div key={group.key} className="space-y-2">
                  <div className="flex items-center space-x-2">
                    <h2 className="text-sm font-medium">{group.label}</h2>
                    <Chip size="sm" radius="sm" variant="flat">
                      {groupItems.length}
                    </Chip>
                  </div>
                  <div className="w-full overflow-x-auto">
                    <Table
                      fullWidth
                      radius="md"
                      aria-label={`${group.label}下载列表`}
                      removeWrapper
                      classNames={{
                        th: "first:rounded-s-medium last:rounded-e-medium",
                      }}
                    >
                      <TableHeader className="rounded-medium">
                        <TableColumn width={350}>文件</TableColumn>
                        <TableColumn align="center">状态</TableColumn>
                        <TableColumn width={120} align="center">
                          大小
                        </TableColumn>
                        <TableColumn width={120} align="center">
                          下载时间
                        </TableColumn>
                        <TableColumn width={120} align="center">
                          操作
                        </TableColumn>
                      </TableHeader>
                      <TableBody items={groupItems}>{item => renderRow(item)}</TableBody>
                    </Table>
                  </div>
                </div>
              );
            })
          )}
        </CardBody>
      </Card>
    </ScrollContainer>
  );
};

export default DownloadList;
