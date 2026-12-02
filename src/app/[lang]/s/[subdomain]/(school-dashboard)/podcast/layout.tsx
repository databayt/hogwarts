// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { PodcastShell } from "@/components/school-dashboard/podcast/listener/shell"
import { canManagePodcast } from "@/components/school-dashboard/podcast/permissions"
import { getWebViewer } from "@/components/school-dashboard/podcast/viewer"

export default async function PodcastLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const viewer = await getWebViewer()
  return (
    <PodcastShell canManage={canManagePodcast(viewer?.role)}>
      {children}
    </PodcastShell>
  )
}
