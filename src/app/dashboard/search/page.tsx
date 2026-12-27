import * as React from "react";
import { SearchAssistant } from "@/components/search/search-assistant";

export default function SearchPage() {
  return (
    <React.Suspense fallback={<div className="text-sm text-[#6E6E73]">Loading AI search...</div>}>
      <SearchAssistant />
    </React.Suspense>
  );
}
