import React from 'react';
import './tokens.css';

export interface TableProps extends React.TableHTMLAttributes<HTMLTableElement> {
  /** 紧凑行高 34，用于设置面板里的小表格 */
  compact?: boolean;
}

/** 表格：行高 44、表头 12/500；外壳负责横向滚动与描边 */
export const Table: React.FC<TableProps> = ({ compact, className = '', children, ...rest }) => (
  <div className="kb-table__wrap">
    <table {...rest} className={`kb-table${compact ? ' kb-table--compact' : ''} ${className}`}>
      {children}
    </table>
  </div>
);

export interface TableHeadCellProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  /** 数字列：等宽字号，避免刷新时数字左右跳 */
  num?: boolean;
}

export const Th: React.FC<TableHeadCellProps> = ({ num, className = '', children, ...rest }) => (
  <th {...rest} className={`${num ? 'kb-num ' : ''}${className}`}>
    {children}
  </th>
);

export interface TableCellProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  num?: boolean;
}

export const Td: React.FC<TableCellProps> = ({ num, className = '', children, ...rest }) => (
  <td {...rest} className={`${num ? 'kb-num ' : ''}${className}`}>
    {children}
  </td>
);

export default Table;
