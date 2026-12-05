import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import type { TestId } from "@/lib/api/types";
import type { TestProps } from "./types";

// Each test loads only when its gate comes up (MediaPipe is large), and never on the server.
const loading = () => <p className="mt-5 text-[17px]" role="status">Loading the test…</p>;

export const TEST_COMPONENTS: { [T in TestId]: ComponentType<TestProps<T>> } = {
  pursuit: dynamic(() => import("./pursuit"), { ssr: false, loading }),
  light_move: dynamic(() => import("./light_move"), { ssr: false, loading }),
  hand_over_face: dynamic(() => import("./hand_over_face"), { ssr: false, loading }),
  mirror_hand: dynamic(() => import("./mirror_hand"), { ssr: false, loading }),
};
