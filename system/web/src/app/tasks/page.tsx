"use client";

import { SignedInPage } from "@/components/signed-in-page";
import { TasksBoard } from "@/components/tasks/tasks-board";

export default function TasksPage() {
  return <SignedInPage scene="work">{(user) => <TasksBoard key={user.id} user={user} />}</SignedInPage>;
}
