import * as SliderPrimitive from '@radix-ui/react-slider';
export function Slider({value,min,max,onValueChange,label}:{value:number;min:number;max:number;onValueChange:(value:number)=>void;label:string}) {
  return <SliderPrimitive.Root className="slider" min={min} max={max} value={[value]} onValueChange={([next])=>onValueChange(next)} aria-label={label}><SliderPrimitive.Track className="slider-track"><SliderPrimitive.Range className="slider-range"/></SliderPrimitive.Track><SliderPrimitive.Thumb className="slider-thumb" aria-label={label}/></SliderPrimitive.Root>;
}
