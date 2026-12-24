import type { ImageMetadata } from "astro";
import { getCollection } from "astro:content";
import { sortPostsNewestFirst } from "~/lib/utils";
import driveworthImage from "~/assets/projects/driveworth.png";
import hawkguardImage from "~/assets/projects/hawkguard.png";
import linkpetImage from "~/assets/projects/linkpet-1.png";
import tap2goImage from "~/assets/projects/tap2go.png";
import blogScreen from "~/assets/projects/screens/blog.webp";
import driveworthScreen from "~/assets/projects/screens/driveworth.webp";
import hawkguardScreen from "~/assets/projects/screens/hawkguard.webp";
import linkpetScreen from "~/assets/projects/screens/linkpet.webp";
import tap2goScreen from "~/assets/projects/screens/tap2go.webp";

export interface Project {
  /** Referenced by a post's `project` frontmatter field. */
  id: string;
  name: string;
  description: string;
  status: string;
  color: "paper" | "pink" | "yellow" | "lime" | "violet";
  stack: string[];
  /** Live site of the project, opened in a new tab. */
  siteUrl?: string;
  /** Bare 19.5:9 screen, status bar included, shown on the phone of the projects page. */
  screen: { src: ImageMetadata; alt: string };
  /** Portrait crop of the app; `side` is the part of the screenshot to keep. */
  image?: {
    src: ImageMetadata;
    alt: string;
    side: "left" | "top" | "right";
    /** Closes in on the phone, past the simulator window around it. */
    zoom?: { scale: number; origin: string };
  };
}

export const projects: Project[] = [
  {
    id: "linkpet",
    name: "LinkPet",
    description: "AR 與 AI 陪伴 App 概念，讓虛擬角色在 2D / AR 模式出現在生活空間裡，支援語音互動、觸碰與餵食反應。雙人合作的比賽型專案練習。",
    status: "Prototype",
    color: "pink",
    stack: ["SwiftUI", "ARKit", "RealityKit"],
    screen: { src: linkpetScreen, alt: "LinkPet 首頁：選擇角色與 2D 陪伴、AR 空間模式" },
    image: { src: linkpetImage, alt: "LinkPet 首頁：選擇角色與 2D 陪伴、AR 空間模式", side: "top" },
  },
  {
    id: "driveworth",
    name: "DriveWorth",
    description: "買車前的養車成本評估工具，用里程節點預算卡把保養、稅金、保險和油耗變成白話的長期成本提醒。",
    status: "In Development",
    color: "violet",
    stack: ["Flutter", "Data Model"],
    screen: { src: driveworthScreen, alt: "DriveWorth 的 TCO 總擁有成本分析畫面" },
    image: { src: driveworthImage, alt: "DriveWorth 的 TCO 總擁有成本分析畫面", side: "right", zoom: { scale: 1.17, origin: "35% 51%" } },
  },
  {
    id: "hawkguard",
    name: "HawkGuard",
    description: "反詐騙 App 概念，輸入文字、網址、電話或圖片後取得風險提示，並整合分析紀錄與社群回報。",
    status: "Prototype",
    color: "paper",
    stack: ["Flutter"],
    screen: { src: hawkguardScreen, alt: "HawkGuard 首頁：電話、網址、文字、圖片四種快速分析" },
    image: { src: hawkguardImage, alt: "HawkGuard 首頁：電話、網址、文字、圖片四種快速分析", side: "right", zoom: { scale: 1.226, origin: "28% 50%" } },
  },
  {
    id: "tap2go",
    name: "Tap2Go",
    description: "第一個自己完成的 Flutter App，從環境安裝、頁面切換、互動回饋到 Android APK Release 都走過一次。",
    status: "Practice",
    color: "yellow",
    stack: ["Flutter", "Dart"],
    screen: { src: tap2goScreen, alt: "Tap2Go 首頁：紫色 App Bar 與底部導覽列" },
    image: { src: tap2goImage, alt: "Tap2Go 首頁：紫色 App Bar 與底部導覽列", side: "left", zoom: { scale: 1.246, origin: "81% 40%" } },
  },
  {
    id: "blog",
    name: "this blog",
    description: "你正在看的這個網站。用 Astro 靜態產生，Neubrutalism 風格加上少量 GSAP 動效，放開發筆記、專案紀錄和近況。",
    status: "Live",
    color: "lime",
    stack: ["Astro", "Tailwind v4", "GSAP"],
    screen: { src: blogScreen, alt: "這個網站的首頁：立體的 DETHANEV 方塊字" },
  },
];

/** Link to the newest published post for each project id that has one. */
export async function getProjectPostHrefs(): Promise<Map<string, string>> {
  const posts = sortPostsNewestFirst(await getCollection("posts", ({ data }) => !data.draft && !!data.project));
  const hrefs = new Map<string, string>();
  for (const post of posts) {
    if (post.data.project && !hrefs.has(post.data.project)) hrefs.set(post.data.project, `/blog/${post.id}/`);
  }
  return hrefs;
}
