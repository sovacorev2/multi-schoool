"use client";

import { ClassProvider } from "@/lib/class-context";
import { SchoolProvider } from "@/lib/school-context";
import { TestSchoolBanner } from "@/components/test-school-banner";
import type { ReactNode } from "react";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <SchoolProvider>
      <TestSchoolBanner />
      <ClassProvider>{children}</ClassProvider>
    </SchoolProvider>
  );
}
