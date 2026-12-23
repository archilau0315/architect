/**
 * 卡片属性检查器（v4）
 * 只读展示选中卡片的类型、状态、提示词与产物入口。
 */
import React, { useEffect, useState } from 'react';
import { Copy, ExternalLink, Square } from 'lucide-react';
import Button from '../../ui/Button';
import Chip from '../../ui/Chip';
import Select from '../../ui/Select';
import { StudioCardData, StudioCardKind } from '../cards/types';
import { cardLabel, statusLabel } from '../ui/i18n';
import { useStudioUi } from '../ui/theme';
import { DeliveryVersion, cancelJob, fetchCanvasProjection } from '../api/studioClient';

const KIND_LABEL: Record<StudioCardKind, string> = {
  chat: '对话',
  image: '图片',
  video: '视频',
  ppt: 'PPT',
  html: 'HTML',
  audio: '音频'
};

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--kb-line)' }}>
    <span className="kb-caption" style={{ width: 56, flex: 'none', paddingTop: 2 }}>{label}</span>
    <div style={{ minWidth: 0, flex: 1 }}>{children}</div>
  </div>
);

const CardInspector: React.FC<{
  card: StudioCardData | null;
  onRerun?: () => void;
  onDelete?: () => void;
  projectId?: number | null;
  onAttachRef?: (ref: { type: 'job' | 'task' | 'deliverable' | 'task_run'; id: string } | null) => boolean;
  onOpenSource?: (view: 'tasks' | 'deliverables') => void;
}> = ({ card, onRerun, onDelete, projectId, onAttachRef, onOpenSource }) => {
  const { lang } = useStudioUi();
  const [notice, setNotice] = useState('');
  const [tasks, setTasks] = useState<Array<{ id: number; title: string; status: string; seq?: number }>>([]);
  const [versions, setVersions] = useState<DeliveryVersion[]>([]);
  const [runs, setRuns] = useState<Array<{ id: number; taskId: number; runNo: number; status: string; taskTitle?: string | null }>>([]);
  const [taskPick, setTaskPick] = useState('');
  const [versionPick, setVersionPick] = useState('');
  const [runPick, setRunPick] = useState('');

  useEffect(() => {
    if (!projectId || !card) return;
    let alive = true;
    fetchCanvasProjection(projectId)
      .then((data) => {
        if (!alive) return;
        setTasks((data.tasks || []).map((task) => ({ id: task.id, title: task.title, status: task.status, seq: task.seq })));
        setVersions(data.delivery?.versions || []);
        setRuns((data.taskRuns || []).map((run) => ({ id: run.id, taskId: run.taskId, runNo: run.runNo, status: run.status, taskTitle: run.taskTitle })));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [projectId, card?.shapeId, card?.ref?.type, card?.ref?.id]);

  const handleCancel = async () => {
    if (!card?.jobId) {
      setNotice('该卡片没有关联任务');
      return;
    }
    try {
      await cancelJob(card.jobId);
      setNotice('已请求取消，任务会在下一个检查点停止');
    } catch (err: any) {
      setNotice(err?.message || '取消失败');
    }
  };

  if (!card) {
    return (
      <div style={{ padding: '32px 8px', textAlign: 'center' }}>
        <p className="kb-body" style={{ margin: 0, color: 'var(--kb-text-2)' }}>未选中卡片</p>
        <p className="kb-caption" style={{ marginTop: 6 }}>在画布上点选一张卡片，这里会显示它的参数与产物。</p>
      </div>
    );
  }

  const tone = card.status === 'failed' ? 'err' : card.status === 'running' ? 'warn' : 'ok';
  const fileUrl = card.fileUrl || card.videoUrl || card.images?.[0]?.url || '';

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span className="kb-subtitle" style={{ fontSize: 14 }}>{card.title || cardLabel(lang, card.kind)}</span>
        <Chip tone={tone as 'ok' | 'warn' | 'err'} dot>{statusLabel(lang, card.status)}</Chip>
      </div>

      <Row label="类型"><span className="kb-body" style={{ fontSize: 13 }}>{KIND_LABEL[card.kind] || card.kind}</span></Row>
      <Row label="状态"><span className="kb-body" style={{ fontSize: 13 }}>{statusLabel(lang, card.status)}</span></Row>

      {(onRerun || onDelete) && (
        <div style={{ display: 'flex', gap: 6, margin: '10px 0' }}>
          {onRerun && (
            <Button variant="tonal" size="sm" onClick={onRerun}>重跑此节点</Button>
          )}
          {onDelete && (
            <Button variant="ghost" size="sm" onClick={onDelete}>删除节点</Button>
          )}
        </div>
      )}

      <Row label="提示词">
        <p className="kb-body" style={{ margin: 0, fontSize: 12, lineHeight: 1.6, color: 'var(--kb-text-2)', wordBreak: 'break-word' }}>
          {card.prompt || '—'}
        </p>
        {card.prompt && (
          <Button
            variant="ghost"
            size="sm"
            icon={<Copy size={12} />}
            style={{ marginTop: 6, height: 28, padding: '0 8px' }}
            onClick={() => navigator.clipboard?.writeText(card.prompt)}
          >
            复制
          </Button>
        )}
      </Row>

      {card.text && card.kind === 'chat' && (
        <Row label="回答">
          <p className="kb-caption" style={{ margin: 0, maxHeight: 160, overflow: 'auto', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>
            {card.text}
          </p>
        </Row>
      )}

      {card.error && (
        <Row label="错误">
          <p className="kb-caption" style={{ margin: 0, color: 'var(--kb-err)' }}>{card.error}</p>
        </Row>
      )}

      {projectId && onAttachRef && (
        <Row label="来源">
          <div style={{ display: 'grid', gap: 6 }}>
            <span className="kb-caption">
              当前引用：{card.ref ? `${card.ref.type} / ${card.ref.id}` : '无（卡片由提示词直接生成）'}
            </span>
            {card.ref && (card.ref.type === 'task' || card.ref.type === 'deliverable' || card.ref.type === 'task_run') && onOpenSource && (
              <Button
                variant="ghost"
                size="sm"
                icon={<ExternalLink size={12} />}
                style={{ height: 26, padding: '0 8px', justifySelf: 'start' }}
                onClick={() => onOpenSource(card.ref!.type === 'deliverable' ? 'deliverables' : 'tasks')}
              >
                查看来源
              </Button>
            )}
            {tasks.length > 0 && (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <Select className="min-w-0 flex-1" style={{ height: 28 }} value={taskPick} onChange={(e) => setTaskPick(e.target.value)}>
                  <option value="">关联任务…</option>
                  {tasks.map((task) => (
                    <option key={task.id} value={task.id}>#{task.seq ?? task.id} {task.title}（{task.status}）</option>
                  ))}
                </Select>
                <Button
                  variant="ghost"
                  size="sm"
                  style={{ height: 26, padding: '0 8px' }}
                  disabled={!taskPick}
                  onClick={() => {
                    if (onAttachRef({ type: 'task', id: taskPick })) {
                      setTaskPick('');
                      setNotice('已关联任务，保存后生效');
                    }
                  }}
                >
                  关联
                </Button>
              </div>
            )}
            {versions.length > 0 && (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <Select className="min-w-0 flex-1" style={{ height: 28 }} value={versionPick} onChange={(e) => setVersionPick(e.target.value)}>
                  <option value="">关联交付版本…</option>
                  {versions.map((version) => (
                    <option key={version.id} value={version.id}>
                      {version.title} v{version.version}（{(version.formats || []).join('/')} · {version.status}）
                    </option>
                  ))}
                </Select>
                <Button
                  variant="ghost"
                  size="sm"
                  style={{ height: 26, padding: '0 8px' }}
                  disabled={!versionPick}
                  onClick={() => {
                    if (onAttachRef({ type: 'deliverable', id: versionPick })) {
                      setVersionPick('');
                      setNotice('已关联交付版本，保存后生效');
                    }
                  }}
                >
                  关联
                </Button>
              </div>
            )}
            {runs.length > 0 && (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <Select className="min-w-0 flex-1" style={{ height: 28 }} value={runPick} onChange={(e) => setRunPick(e.target.value)}>
                  <option value="">关联运行版本…</option>
                  {runs.map((run) => (
                    <option key={run.id} value={run.id}>
                      #{run.runNo} {run.taskTitle || `任务 ${run.taskId}`}（{run.status}）
                    </option>
                  ))}
                </Select>
                <Button
                  variant="ghost"
                  size="sm"
                  style={{ height: 26, padding: '0 8px' }}
                  disabled={!runPick}
                  onClick={() => {
                    if (onAttachRef({ type: 'task_run', id: runPick })) {
                      setRunPick('');
                      setNotice('已关联运行版本，保存后生效');
                    }
                  }}
                >
                  关联
                </Button>
              </div>
            )}
            {card.ref && (
              <Button
                variant="ghost"
                size="sm"
                style={{ height: 26, padding: '0 8px', justifySelf: 'start' }}
                onClick={() => {
                  if (onAttachRef(null)) setNotice('已清除引用');
                }}
              >
                清除引用
              </Button>
            )}
          </div>
        </Row>
      )}

      {card.status === 'running' && (
        <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Button
            variant="ghost"
            size="sm"
            icon={<Square size={12} />}
            onClick={handleCancel}
            disabled={!card.jobId}
          >
            停止生成
          </Button>
          {notice && <span className="kb-caption">{notice}</span>}
        </div>
      )}

      {card.status !== 'running' && notice && (
        <p className="kb-caption" style={{ marginTop: 8 }}>{notice}</p>
      )}

      {fileUrl && (
        <a
          href={fileUrl}
          target="_blank"
          rel="noreferrer"
          className="kb-btn kb-btn--tonal kb-btn--sm"
          style={{ marginTop: 12, textDecoration: 'none', display: 'inline-flex' }}
        >
          <ExternalLink size={13} /> 打开产物
        </a>
      )}
    </div>
  );
};

export default CardInspector;
