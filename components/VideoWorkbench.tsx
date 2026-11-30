import React, { useCallback, useRef, useState } from 'react';
import VideoGenerator from './VideoGenerator.tsx';
import type { VideoGeneratorProps } from './VideoGenerator.tsx';
import ProjectScenePanel from './ProjectScenePanel.tsx';
import type { SceneDraft } from './ProjectScenePanel.tsx';
import AssetPanel from './AssetPanel.tsx';
import StoryboardCanvas from './video/canvas/StoryboardCanvas.tsx';
import type { VideoScene } from '../services/videoWorkbenchApi.ts';
import { updateScene } from '../services/videoWorkbenchApi.ts';
import type { VideoTask } from '../services/videoTaskApi.ts';

/**
 * 视频工作台三栏布局（P1-B / P2）
 * 左：项目/分镜；中：生成面板或分镜画布（顶部切换，生成面板保持挂载不丢状态）；右：可复用资产。
 * 小屏隐藏左右栏，主生成面板保持全宽，原行为不变。
 */

interface VideoWorkbenchProps extends Omit<VideoGeneratorProps, 'appliedPrompt'> {
  /** 递增时重挂载生成面板（对应原 key={videoKey}） */
  resetKey?: number;
}

type CenterView = 'generate' | 'canvas';

export const VideoWorkbench: React.FC<VideoWorkbenchProps> = ({ resetKey, ...generatorProps }) => {
  const [projectId, setProjectId] = useState<number | null>(null);
  const [selectedScene, setSelectedScene] = useState<VideoScene | null>(null);
  const [appliedPrompt, setAppliedPrompt] = useState<{ text: string; nonce: number } | null>(null);
  const [sceneRefreshKey, setSceneRefreshKey] = useState(0);
  const [centerView, setCenterView] = useState<CenterView>('generate');
  const draftRef = useRef<SceneDraft | null>(null);

  const handleDraftChange = useCallback((draft: SceneDraft) => {
    draftRef.current = draft;
  }, []);
  const getDraft = useCallback(() => draftRef.current, []);

  const handleUseScene = (scene: VideoScene) => {
    setSelectedScene(scene);
    setAppliedPrompt({ text: scene.prompt || '', nonce: Date.now() });
  };

  // 画布双击节点：载入生成面板并回到生成视图
  const handleCanvasOpen = (scene: VideoScene) => {
    handleUseScene(scene);
    setCenterView('generate');
  };

  const handleCanvasSelect = useCallback((scene: VideoScene | null) => {
    setSelectedScene(scene);
  }, []);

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

  const tabClass = (active: boolean) =>
    `px-2.5 py-1 rounded-lg text-[10px] font-semibold transition-all ${
      active ? 'bg-blue-500/20 text-blue-300' : 'text-white/40 hover:text-white/70'
    }`;

  return (
    <div className="flex items-start gap-4 w-full">
      <aside className="hidden lg:block w-[220px] xl:w-[240px] shrink-0 sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto">
        <ProjectScenePanel
          onUseScene={handleUseScene}
          onProjectChange={setProjectId}
          onSceneChange={setSelectedScene}
          getDraft={getDraft}
          refreshKey={sceneRefreshKey}
          externalSelectedSceneId={selectedScene?.sceneId ?? null}
        />
      </aside>

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-white/[0.04] border border-white/[0.08]">
            <button type="button" onClick={() => setCenterView('generate')} className={tabClass(centerView === 'generate')}>
              生成 / Generate
            </button>
            <button
              type="button"
              onClick={() => setCenterView('canvas')}
              disabled={!projectId}
              className={`${tabClass(centerView === 'canvas')} disabled:opacity-30`}
              title={projectId ? '分镜画布 / Storyboard canvas' : '请先选择项目 / Select a project first'}
            >
              画布 / Canvas
            </button>
          </div>
          {centerView === 'canvas' && (
            <span className="text-[10px] text-white/25 hidden sm:inline">拖动节点排布，双击载入生成面板</span>
          )}
        </div>

        <div className={centerView === 'generate' ? 'block' : 'hidden'}>
          <VideoGenerator
            key={resetKey}
            {...generatorProps}
            appliedPrompt={appliedPrompt}
            onDraftChange={handleDraftChange}
            activeTaskId={selectedScene?.taskId ?? null}
            onLinkTask={selectedScene ? handleLinkTask : undefined}
          />
        </div>

        {centerView === 'canvas' && (
          <StoryboardCanvas
            projectId={projectId}
            selectedSceneId={selectedScene?.sceneId ?? null}
            refreshKey={sceneRefreshKey}
            onSelectScene={handleCanvasSelect}
            onUseScene={handleCanvasOpen}
          />
        )}
      </div>

      <aside className="hidden xl:block w-[240px] shrink-0 sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto">
        <AssetPanel projectId={projectId} sceneId={selectedScene?.sceneId ?? null} />
      </aside>
    </div>
  );
};

export default VideoWorkbench;
