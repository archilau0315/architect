import React from 'react';
import './tokens.css';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

/** 空状态：列表、面板没数据时统一用这个，不要各页面自己写“暂无内容” */
export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className = ''
}) => (
  <div className={`kb-empty ${className}`}>
    {icon && <span className="kb-empty__icon">{icon}</span>}
    <span className="kb-empty__title">{title}</span>
    {description && <span className="kb-empty__desc">{description}</span>}
    {action && <span className="kb-empty__action">{action}</span>}
  </div>
);

export default EmptyState;
