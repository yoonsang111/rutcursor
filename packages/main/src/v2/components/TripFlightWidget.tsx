import React, { useEffect, useRef, useState } from "react";

// 트립닷컴 파트너 항공권 검색 위젯 (제휴 코드 포함). 트립닷컴이 준 크기 그대로 불러온다.
const WIDGETS = {
  wide: { id: "S828991", src: "https://kr.trip.com/partners/ad/S828991?Allianceid=5017790&SID=92571095&trip_sub1=", width: 900, height: 200 },
  narrow: { id: "S22198955", src: "https://kr.trip.com/partners/ad/S22198955?Allianceid=5017790&SID=92571095&trip_sub1=", width: 320, height: 320 },
};

/**
 * 담는 칸이 900px 이상이면 가로형(900x200), 그보다 좁으면 모바일용(320x320)을 쓴다.
 * 모바일용도 들어갈 자리가 320px보다 좁으면(아주 작은 휴대폰) 칸 폭에 맞춰 살짝 줄인다.
 */
export function TripFlightWidget() {
  const boxRef = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState<number | null>(null);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const update = () => setBoxWidth(box.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // 폭을 재기 전에는 아무 위젯도 띄우지 않는다 (두 위젯을 번갈아 불러오지 않게)
  const widget = boxWidth === null ? null : boxWidth >= WIDGETS.wide.width ? WIDGETS.wide : WIDGETS.narrow;
  const scale = widget && boxWidth ? Math.min(1, boxWidth / widget.width) : 1;

  return (
    <div ref={boxRef} className="w-full">
      {widget && (
        <div className="mx-auto md:mx-0" style={{ width: widget.width * scale, height: widget.height * scale }}>
          <iframe
            key={widget.id}
            id={widget.id}
            src={widget.src}
            title="트립닷컴 항공권 검색"
            width={widget.width}
            height={widget.height}
            scrolling="no"
            frameBorder={0}
            style={{ border: "none", transform: `scale(${scale})`, transformOrigin: "top left" }}
          />
        </div>
      )}
    </div>
  );
}
