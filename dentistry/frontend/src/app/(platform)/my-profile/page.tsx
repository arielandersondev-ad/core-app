import { MyProfilePage } from "@/features/my-profile/views/my-profile-page";

export default async function MyProfileRoute({ searchParams }: PageProps<"/my-profile">) {
  const { calendar } = await searchParams;
  return <MyProfilePage calendarResult={typeof calendar === "string" ? calendar : undefined} />;
}
