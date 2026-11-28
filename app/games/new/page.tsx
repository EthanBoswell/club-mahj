import { redirect } from "next/navigation";

// Tables are reserved from open play on the club calendar now.
export default function NewGame() {
  redirect("/calendar");
}
