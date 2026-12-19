// 주소 → 시 단위 지역. 군 지역은 군 이름을 돌려주고, 알 수 없으면 null.
const METRO: Record<string, string> = {
  서울: '서울특별시', 부산: '부산광역시', 대구: '대구광역시', 인천: '인천광역시', 광주: '광주광역시',
  대전: '대전광역시', 울산: '울산광역시', 세종: '세종특별자치시',
};
const PROVINCE = /^(경기|강원|충청북|충청남|충북|충남|전라북|전라남|전북|전남|경상북|경상남|경북|경남|제주)(특별자치도|도)?(?=\s|[가-힣])\s*/;

export function regionOf(address?: string | null): string | null {
  const a = (address ?? '').replace(/^[\s([]*\d{5}[\s)\]]*/, '').replace(/\s+/g, ' ').trim(); // 우편번호 제거
  if (!a) return null;

  // 경기도 광주시와 광주광역시 구분
  if (/^광주시/.test(a) && !/^광주시 ?(동구|서구|남구|북구|광산구)/.test(a)) return '광주시';

  const metro = a.match(/^(서울|부산|대구|인천|광주|대전|울산|세종)(특별자치시|특별시|광역시|시)?(?=\s|$|[가-힣]+[구군읍면동로길])/);
  if (metro) return METRO[metro[1]];

  if (/^제주시/.test(a)) return '제주시';
  const province = a.match(PROVINCE);
  if (province) {
    const city = a.slice(province[0].length).match(/^([가-힣]{1,4}?[시군])(?=\s|$|[가-힣]+[구읍면동로길])/);
    return city ? city[1] : null;
  }
  return a.match(/^([가-힣]{1,4}[시군])(?=\s|$)/)?.[1] ?? null;
}
