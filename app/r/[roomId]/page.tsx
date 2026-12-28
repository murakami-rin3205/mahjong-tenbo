import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RoomApp } from "@/components/RoomApp";

// 部屋のページをホーム画面に追加した時は、アイコンからその部屋が直接開くようにする
export async function generateMetadata({ params }: { params: Promise<{ roomId: string }> }): Promise<Metadata> {
  const { roomId } = await params;
  if (!/^[a-z0-9]{8,24}$/.test(roomId)) return {};
  return { manifest: `/r/${roomId}/manifest.webmanifest` };
}

export default async function RoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  if (!/^[a-z0-9]{8,24}$/.test(roomId)) notFound();
  return <RoomApp roomId={roomId} />;
}
