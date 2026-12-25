/**
 * 画布卡片形状（P1）
 * 五类卡片共用一种 shape，通过 kind 区分渲染，便于快照与迁移。
 */
import React from 'react';
import { BaseBoxShapeUtil, RecordProps, T, TLBaseShape } from 'tldraw';
import { HTMLContainer } from '@tldraw/editor';
import CardBody from './CardBody';
import { StudioCardProps, toCardData } from './types';
import { currentLang } from '../ui/theme';

export const STUDIO_CARD_TYPE = 'studio-card' as const;

export type StudioCardShape = TLBaseShape<typeof STUDIO_CARD_TYPE, StudioCardProps>;

export class StudioCardShapeUtil extends BaseBoxShapeUtil<StudioCardShape> {
  static override type = STUDIO_CARD_TYPE;

  static override props: RecordProps<StudioCardShape> = {
    w: T.number,
    h: T.number,
    kind: T.string,
    title: T.string,
    prompt: T.string,
    status: T.string,
    text: T.string,
    imagesJson: T.string,
    videoUrl: T.string,
    fileUrl: T.string,
    jobId: T.string,
    error: T.string
  };

  getDefaultProps(): StudioCardShape['props'] {
    return {
      w: 380,
      h: 320,
      kind: 'chat',
      title: currentLang() === 'zh' ? '对话' : 'Chat',
      prompt: '',
      status: 'succeeded',
      text: '',
      imagesJson: '',
      videoUrl: '',
      fileUrl: '',
      jobId: '',
      error: ''
    };
  }

  component(shape: StudioCardShape) {
    return (
      <HTMLContainer
        style={{
          width: shape.props.w,
          height: shape.props.h,
          pointerEvents: 'all',
          overflow: 'hidden',
          borderRadius: 12
        }}
      >
        <CardBody data={toCardData(shape.props)} />
      </HTMLContainer>
    );
  }

  /** tldraw v5 的选中描边走 Path2D，必须显式实现，否则渲染时报 getIndicatorPath 缺失 */
  override getIndicatorPath(shape: StudioCardShape): Path2D {
    const path = new Path2D();
    path.roundRect(0, 0, shape.props.w, shape.props.h, 12);
    return path;
  }
}
