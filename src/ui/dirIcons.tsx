/** Стрелки, которые показывают направление чтения: в арабском интерфейсе зеркальны (.flip-x в styles/rtl.css) */
import * as P from '@phosphor-icons/react';
import type { Icon, IconProps } from '@phosphor-icons/react';
import { forwardRef } from 'react';
import { isRtl } from '../i18n/index';

const dir = (I: Icon): Icon =>
  isRtl ? (forwardRef<SVGSVGElement, IconProps>(({ className, ...p }, ref) => <I ref={ref} className={className ? className + ' flip-x' : 'flip-x'} {...p} />) as Icon) : I;

export const CaretLeft = dir(P.CaretLeft);
export const CaretRight = dir(P.CaretRight);
export const ArrowLeft = dir(P.ArrowLeft);
export const ArrowRight = dir(P.ArrowRight);
export const ArrowElbowDownRight = dir(P.ArrowElbowDownRight);
export const ArrowElbowLeftUp = dir(P.ArrowElbowLeftUp);
export const SkipForward = dir(P.SkipForward);
export const ArrowUUpLeft = dir(P.ArrowUUpLeft);
