import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';

export type VisualDesignReportKind =
  | 'short_drama_storyboard'
  | 'short_drama_reference_assets'
  | 'short_drama_characters'
  | 'short_drama_art'
  | 'short_drama_staging'
  | 'staging_draft'
  | 'camera_plan_draft'
  | 'shot_demand_review';

export const reportKinds: VisualDesignReportKind[] = [
  'short_drama_storyboard',
  'short_drama_reference_assets',
  'short_drama_characters',
  'short_drama_art',
  'short_drama_staging',
];

export const reportTitles: Record<VisualDesignReportKind, string> = {
  short_drama_storyboard: '完整分镜报告',
  short_drama_reference_assets: '完整参考素材',
  short_drama_characters: '完整人物档案',
  short_drama_art: '完整美术设定',
  short_drama_staging: '完整场面调度',
  staging_draft: '站位草稿',
  camera_plan_draft: '机位图',
  shot_demand_review: '逐镜素材检查',
};

interface VisualDesignReportDrawerProps {
  open: boolean;
  kind: VisualDesignReportKind | null;
  onClose: () => void;
  onRestoreFocus: () => void;
  children: ReactNode;
  title?: string;
}

export function VisualDesignReportDrawer({ open, kind, onClose, onRestoreFocus, children, title: customTitle }: VisualDesignReportDrawerProps) {
  const title = customTitle ?? (kind ? reportTitles[kind] : '');
  return <DialogPrimitive.Root open={open} onOpenChange={next => { if (!next) onClose(); }}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="vd-drawer-overlay"/>
      <DialogPrimitive.Content
        className="vd-drawer"
        aria-describedby={undefined}
        onCloseAutoFocus={event => { event.preventDefault(); onRestoreFocus(); }}
      >
        <header className="vd-drawer-head">
          <DialogPrimitive.Title className="vd-drawer-title">{title}</DialogPrimitive.Title>
          <DialogPrimitive.Close className="vd-drawer-close" aria-label="关闭完整报告"><X size={18}/></DialogPrimitive.Close>
        </header>
        <div className="vd-drawer-body">{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>;
}
