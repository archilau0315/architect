/**
 * 画布沉淀（P3）
 * 把工作室生成结果写入工作台默认项目「魔法学校」，作为分镜沉淀。
 * 只做新增，不修改已有项目与分镜。
 */
import { createProject, createScene, listProjects, updateScene } from './videoWorkbenchApi.ts';

const MAGIC_PROJECT_NAME = '魔法学校';

export interface SaveToCanvasParams {
  prompt: string;
  mode: 'text' | 'keyframe';
  seconds: number;
  aspectRatio: string | null;
  model: string;
  videoId: string | null;
  url: string;
}

export interface SaveToCanvasResult {
  projectId: number;
  sceneId: number;
}

export async function saveVideoToCanvas(params: SaveToCanvasParams): Promise<SaveToCanvasResult> {
  const projects = await listProjects();
  let project = projects.find((item) => item.name === MAGIC_PROJECT_NAME);

  if (!project) {
    project = await createProject({
      name: MAGIC_PROJECT_NAME,
      outline: '魔法学校视频工作室自动沉淀的生成结果',
      style: 'default',
    });
  }

  const scene = await createScene(project.projectId, {
    title: params.prompt.slice(0, 40),
    prompt: params.prompt,
    shotNote: params.mode === 'keyframe' ? '首尾帧生成' : '文生视频',
    model: params.model,
    params: {
      mode: params.mode,
      seconds: params.seconds,
      aspectRatio: params.aspectRatio,
      resolution: '720P',
      videoId: params.videoId,
      url: params.url,
      channel: 'agnes',
    },
    estimatedCost: 0,
  });

  // 封面与状态属于可选字段，失败不影响沉淀结果
  try {
    await updateScene(project.projectId, scene.sceneId, {
      coverUrl: params.url,
      taskId: params.videoId || undefined,
      status: 'succeeded',
    });
  } catch {
    /* 后端字段白名单不同步时忽略 */
  }

  return { projectId: project.projectId, sceneId: scene.sceneId };
}
