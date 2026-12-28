import { notFound } from "next/navigation";
import { RoomApp } from "@/components/RoomApp";

export default async function RoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;
  if (!/^[a-z0-9]{8,24}$/.test(roomId)) notFound();
  return <RoomApp roomId={roomId} />;
}
