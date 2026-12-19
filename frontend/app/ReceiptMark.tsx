/** 등록과 역할 선택 화면에서 공통으로 쓰는 영수증 도해 */
export function ReceiptMark() {
  return (
    <svg viewBox="0 0 248 184" width="248" height="184" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g stroke="var(--blue-300)" strokeWidth="2">
        <path d="M28 54V34a8 8 0 0 1 8-8h20m136 0h20a8 8 0 0 1 8 8v20M28 130v20a8 8 0 0 0 8 8h20m136 0h20a8 8 0 0 0 8-8v-20" />
        <g transform="rotate(-12 116 96)">
          <path fill="var(--blue-100)" d="M69 27h94v131l-10-6-9 6-9-6-10 6-9-6-9 6-10-6-9 6-9-6-10 6Z" />
        </g>
        <g transform="rotate(7 130 92)">
          <path fill="var(--surface-soft)" d="M77 17h106v146l-11-7-10 7-11-7-10 7-11-7-11 7-10-7-11 7-10-7-11 7Z" />
          <path stroke="var(--brand)" strokeWidth="4" d="M96 39h36" />
          <path d="M96 56h68M96 76h26m22 0h20M96 89h32m16 0h20M96 102h18m30 0h20" />
          <path d="M96 116h68" strokeDasharray="3 5" />
          <path stroke="var(--brand)" strokeWidth="3" d="M96 130v9m5-9v9m7-9v9m4-9v9m6-9v9m7-9v9m4-9v9" />
        </g>
        <circle cx="176" cy="136" r="25" fill="var(--blue-100)" />
        <path stroke="var(--brand)" strokeWidth="4" d="m165 136 7 7 14-15" />
      </g>
    </svg>
  );
}
