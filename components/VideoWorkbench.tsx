import React, { useCallback, useRef, useState } from 'react';
import VideoGenerator from './VideoGenerator.tsx';
import type { VideoGeneratorProps } from './VideoGenerator.tsx';
import ProjectScenePanel from './ProjectScenePanel.tsx';
import type { SceneDraft } from './ProjectScenePanel.tsx';
import AssetPanel from './AssetPanel.tsx';
import type { VideoScene } from '../services/videoWorkbenchApi.ts';
import { updateScene } from '../services/videoWorkbenchApi.ts';
import type { VideoTask } from '../services/videoTaskApi.ts';

/**
 * 视频工作台三栏布局（P1-B）
 * 左：项目/分镜；中：原生成面板（保持原样）；右：可复用资产。
 * 小屏隐藏左右栏，主生成面板保持全宽，原行为不变。
 */

interface VideoWorkbenchProps extends Omit<VideoGeneratorProps, 'appliedPrompt'> {
  /** 递增时重挂载生成面板（对应原 key={videoKey}） */
  resetKey?: number;
}

export const VideoWorkbench: React.FC<VideoWorkbenchProps> = ({ resetKey, ...generatorProps }) => {
  const [projectId, setProjectId] = useState<number | null>(null);
  const [selectedScene, setSelectedScene] = useState<VideoScene | null>(null);
  const [appliedPrompt, setAppliedPrompt] = useState<{ text: string; nonce: number } | null>(null);
  const [sceneRefreshKey, setSceneRefreshKey] = useState(0);
  const draftRef = useRef<SceneDraft | null>(null);

  const handleDraftChange = useCallback((draft: SceneDraft) => {
    draftRef.current = draft;
  }, []);
  const getDraft = useCallback(() => draftRef.current, []);

  const handleUseScene = (scene: VideoScene) => {
    setSelectedScene(scene);
    setAppliedPrompt({ text: scene.prompt || '', nonce: Date.now() });
  };

  // 把任务关联到当前选中分镜（用户点击任务行的「关联」按钮）
  const handleLinkTask = useCallback(async (task: VideoTask) => {
    if (!selectedScene || !projectId) return;
    try {
      const saved = await updateScene(projectId, selectedScene.sceneId, { taskId: task.taskId });
      setSelectedScene(saved);
      setSceneRefreshKey((key) => key + 1);
    } catch (error) {
      console.warn('[VideoWorkbench] 关联任务到分镜失败:', error);
    }
  }, [selectedScene, projectId]);

  return (
    <div className="flex items-start gap-4 w-full">
      <aside className="hidden lg:block w-[220px] xl:w-[240px] shrink-0 sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto">
        <ProjectScenePanel
          onUseScene={handleUseScene}
          onProjectChange={setProjectId}
          onSceneChange={setSelectedScene}
          getDraft={getDraft}
          refreshKey={sceneRefreshKey}
        />
      </aside>

      <div className="flex-1 min-w-0">
        <VideoGenerator
          key={resetKey}
          {...generatorProps}
          appliedPrompt={appliedPrompt}
          onDraftChange={handleDraftChange}
          activeTaskId={selectedScene?.taskId ?? null}
          onLinkTask={selectedScene ? handleLinkTask : undefined}
        />
      </div>

      <aside className="hidden xl:block w-[240px] shrink-0 sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto">
        <AssetPanel projectId={projectId} sceneId={selectedScene?.sceneId ?? null} />
      </aside>
    </div>
  );
};

export default VideoWorkbench;
