/**
 * 画布卡片形状（P1）
 * 五类卡片共用一种 shape，通过 kind 区分渲染，便于快照与迁移。
 */
import React from 'react';
import { BaseBoxShapeUtil, RecordProps, T, TLBaseShape } from 'tldraw';
import { HTMLContainer } from '@tldraw/editor';
import CardBody from './CardBody';
import { StudioCardProps, toCardData } from './types';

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
    error: T.string
  };

  getDefaultProps(): StudioCardShape['props'] {
    return {
      w: 380,
      h: 320,
      kind: 'chat',
      title: '对话',
      prompt: '',
      status: 'succeeded',
      text: '',
      imagesJson: '',
      videoUrl: '',
      fileUrl: '',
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
          borderRadius: 16
        }}
      >
        <CardBody data={toCardData(shape.props)} />
      </HTMLContainer>
    );
  }

  indicator(shape: StudioCardShape) {
    return (
      <rect
        width={shape.props.w}
        height={shape.props.h}
        rx={16}
        ry={16}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
      />
    );
  }
}
