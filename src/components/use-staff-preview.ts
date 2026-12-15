"use client";
import {useEffect, useState} from "react";

const portal = "https://learning.yussam.com";
export type PreviewState<T> = {
  page: "speaking" | "voca";
  entry: "list" | "study" | "test";
  today: string;
  completed: Record<string, boolean>;
  canAssess?: boolean;
  programs: string[];
  assignment: T | null;
};
export function tellPreview(type: string, page?: string) {
  window.parent.postMessage({type:"maeil-preview-"+type, page}, portal);
}

// The parent owns the isolated practice session. Only accept data from its exact origin and window.
export function useStaffPreview<T>(program: "speaking" | "voca") {
  const [data, setData] = useState<PreviewState<T> | null>(null);
  useEffect(()=>{
    if (window.parent === window) return;
    // Even with a student cookie in the browser, native shortcuts must remain inside practice.
    function follow(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const anchor=event.target.closest("a");
      if (!anchor) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type !== "click") return;
      const url=new URL(anchor.dataset.practicePath||anchor.href,location.origin);
      if (url.origin === portal) {
        const page=url.pathname.split("/").pop();
        tellPreview("go", page==="portal" ? "home" : page);
      } else if (url.origin === location.origin) {
        if(url.pathname === "/student/history") tellPreview("go","reports");
        else window.dispatchEvent(new CustomEvent("preview-list",{detail:url.pathname === "/student/past" ? "past" : "list"}));
      }
    }
    document.addEventListener("click",follow,true);
    document.addEventListener("auxclick",follow,true);
    function receive(event: MessageEvent) {
      if (event.source !== window.parent || event.origin !== portal || event.data?.type !== "maeil-preview-start") return;
      const payload = event.data.payload;
      if (payload?.page !== program || !Array.isArray(payload.programs) || !payload.programs.includes(program)) return;
      setData(payload);
      window.removeEventListener("message",receive);
    }
    window.addEventListener("message",receive);
    tellPreview("ready");
    return ()=>{
      window.removeEventListener("message",receive);
      document.removeEventListener("click",follow,true);
      document.removeEventListener("auxclick",follow,true);
    };
  },[program]);
  useEffect(()=>{
    if (!data) return;
    tellPreview("rendered");
  },[data]);
  return data;
}
