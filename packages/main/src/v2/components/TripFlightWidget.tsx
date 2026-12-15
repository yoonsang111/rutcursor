import React, { useEffect, useRef, useState } from "react";

// 트립닷컴 파트너 항공권 검색 위젯 (제휴 코드 포함). 트립닷컴이 준 크기 그대로 불러온다.
const WIDGET_SRC = "https://kr.trip.com/partners/ad/S828991?Allianceid=5017790&SID=92571095&trip_sub1=";
const WIDGET_WIDTH = 900;
const WIDGET_HEIGHT = 200;

/**
 * 위젯은 가로 900px 고정이라 좁은 화면에서는 넘친다.
 * 담는 칸의 폭에 맞춰 통째로 줄여(transform) 잘리지 않게 한다. 넓은 화면에서는 원래 크기.
 */
export function TripFlightWidget() {
  const boxRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const update = () => setScale(Math.min(1, box.clientWidth / WIDGET_WIDTH));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={boxRef} className="w-full max-w-[900px]" style={{ height: WIDGET_HEIGHT * scale }}>
      <iframe
        id="S828991"
        src={WIDGET_SRC}
        title="트립닷컴 항공권 검색"
        width={WIDGET_WIDTH}
        height={WIDGET_HEIGHT}
        scrolling="no"
        frameBorder={0}
        style={{ border: "none", transform: `scale(${scale})`, transformOrigin: "top left" }}
      />
    </div>
  );
}
