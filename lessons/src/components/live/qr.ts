// 참여 주소의 QR 코드를 브라우저에서 그린다. 방을 열어야 코드가 정해지므로 빌드할 때 그릴 수 없다.
// 그림의 꼴은 src/components/Qr.astro 와 같다 (같은 qrcode 꾸러미, 같은 여백, 같은 class). 바깥 서비스를 부르지 않는다.
// qrcode 꾸러미는 교사 화면이 대기 화면을 처음 보여 줄 때에만 내려받는다.

export async function qrSvg(url: string, label: string): Promise<SVGSVGElement> {
  const QRCode = await import('qrcode');
  // 흐린 프로젝터 화면에서도 읽히도록 오류 복원 수준을 M 으로 둔다
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const size = modules.size;
  // 둘레에 네 칸의 흰 여백 (QR 규격의 조용한 자리)
  const QUIET = 4;
  let d = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!modules.get(y, x)) continue;
      let run = 1;
      while (x + run < size && modules.get(y, x + run)) run++;
      d += `M${x + QUIET} ${y + QUIET}h${run}v1h-${run}z`;
      x += run;
    }
  }
  const box = size + QUIET * 2;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'qr');
  svg.setAttribute('viewBox', `0 0 ${box} ${box}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.setAttribute('shape-rendering', 'crispEdges');
  const ground = document.createElementNS(NS, 'rect');
  ground.setAttribute('class', 'qr-ground');
  ground.setAttribute('width', String(box));
  ground.setAttribute('height', String(box));
  const ink = document.createElementNS(NS, 'path');
  ink.setAttribute('class', 'qr-ink');
  ink.setAttribute('d', d);
  svg.append(ground, ink);
  return svg;
}
