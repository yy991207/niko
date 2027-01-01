import type { ReactElement } from "react";
import {
  MAX_RECOMMENDED_QUESTIONS,
  useThemeStore,
  type ThemeMode,
} from "../../stores/useThemeStore";
import { cn, isMacPlatform } from "../../lib/utils";
import { Slider } from "../ui/slider";
import { Switch } from "../ui/switch";
import { Input } from "../ui/input";
import { Button } from "../ui/button";
import { Plus, X } from "lucide-react";
import { SettingsRow, SettingsSection } from "./SettingsLayout";

// 可选肤色：白色 / 米色 / 黑色，色点仅用于示意
const SKINS: { value: ThemeMode; label: string; dotClass: string }[] = [
  { value: "light", label: "白色", dotClass: "bg-white border-border" },
  { value: "beige", label: "米色", dotClass: "bg-[#f5efe3] border-[#e0d6c2]" },
  { value: "dark", label: "黑色", dotClass: "bg-[#1f1f1f] border-[#4a4a4a]" },
];

// 外观设置：肤色切换（分段控件，点击即生效）+ 全局字体加粗
export default function AppearancePanel(): ReactElement {
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);
  const bold = useThemeStore((s) => s.bold);
  const setBold = useThemeStore((s) => s.setBold);
  const dockEffect = useThemeStore((s) => s.dockEffect);
  const setDockEffect = useThemeStore((s) => s.setDockEffect);
  const pageRounded = useThemeStore((s) => s.pageRounded);
  const setPageRounded = useThemeStore((s) => s.setPageRounded);
  const sidebarGlass = useThemeStore((s) => s.sidebarGlass);
  const setSidebarGlass = useThemeStore((s) => s.setSidebarGlass);
  const sidebarGlassEnabled = useThemeStore((s) => s.sidebarGlassEnabled);
  const setSidebarGlassEnabled = useThemeStore(
    (s) => s.setSidebarGlassEnabled,
  );
  const showFolderCount = useThemeStore((s) => s.showFolderCount);
  const setShowFolderCount = useThemeStore((s) => s.setShowFolderCount);
  const showFileDate = useThemeStore((s) => s.showFileDate);
  const setShowFileDate = useThemeStore((s) => s.setShowFileDate);
  const recommendedQuestions = useThemeStore((s) => s.recommendedQuestions);
  const setRecommendedQuestions = useThemeStore(
    (s) => s.setRecommendedQuestions,
  );

  return (
    <>
    <SettingsSection title="外观">
      <SettingsRow
        title="肤色"
        description="选择界面配色，点击后立即生效"
        control={
          <div
            role="radiogroup"
            aria-label="肤色"
            className="flex items-center gap-1 rounded-lg bg-accent p-1"
          >
            {SKINS.map((skin) => {
              const active = theme === skin.value;
              return (
                <button
                  key={skin.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setTheme(skin.value)}
                  className={cn(
                    "flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px] transition-colors",
                    active
                      ? "bg-card font-medium text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span
                    className={cn("h-3 w-3 rounded-full border", skin.dotClass)}
                  />
                  {skin.label}
                </button>
              );
            })}
          </div>
        }
      />
      <SettingsRow
        title="字体加粗"
        description="全局文字加粗显示"
        control={
          <Switch
            checked={bold}
            onCheckedChange={setBold}
            aria-label="字体加粗"
          />
        }
      />
      {/* Dock 悬停放大：统一控制左侧会话/目录/产物列表与右侧页签的悬停放大动效 */}
      <SettingsRow
        title="悬停放大"
        description="悬停列表或页签时放大选中项并让相邻项递减；关闭后恢复普通悬停"
        control={
          <Switch
            checked={dockEffect}
            onCheckedChange={setDockEffect}
            aria-label="悬停放大"
          />
        }
      />
      {/* 侧栏毛玻璃：仅 macOS 窗口带 vibrancy，开关控制是否启用，强度控制底色透明度与背景模糊半径 */}
      {isMacPlatform && (
        <>
          <SettingsRow
            title="侧栏磨砂"
            description="开启后左侧边栏透出桌面背景并做模糊；关闭后侧栏使用实色背景"
            control={
              <Switch
                checked={sidebarGlassEnabled}
                onCheckedChange={setSidebarGlassEnabled}
                aria-label="侧栏磨砂"
              />
            }
          />
          <SettingsRow
            title="侧栏模糊度"
            description="0 为不透明，100 为完全透明，数值越大背景越模糊"
            control={
              <div
                className={cn(
                  "flex w-[180px] items-center gap-2",
                  !sidebarGlassEnabled && "pointer-events-none opacity-40",
                )}
              >
                <Slider
                  min={0}
                  max={100}
                  step={1}
                  disabled={!sidebarGlassEnabled}
                  value={[sidebarGlass]}
                  onValueChange={([value]) => setSidebarGlass(value)}
                  aria-label="侧栏模糊度"
                />
                <span className="w-8 shrink-0 text-right text-[12px] tabular-nums text-muted-foreground">
                  {sidebarGlass}
                </span>
              </div>
            }
          />
        </>
      )}
    </SettingsSection>
    {/* 页面分区：面板圆角卡片外观 */}
    <SettingsSection title="页面">
      <SettingsRow
        title="页面圆角"
        description="开启后侧栏、对话区/资料库与预览面板使用圆角卡片样式并留出间隙"
        control={
          <Switch
            checked={pageRounded}
            onCheckedChange={setPageRounded}
            aria-label="页面圆角"
          />
        }
      />
    </SettingsSection>
    {/* 主页面分区：新会话页推荐提问的编辑入口 */}
    <SettingsSection title="主页面">
      <SettingsRow
        title="推荐提问"
        description="新会话页面展示的推荐提问，最多 5 条，每条不超过 30 个字，留空则不展示"
      >
        <div className="mt-3 max-w-[420px] space-y-2">
          {recommendedQuestions.map((question, index) => (
            <div key={index} className="flex items-center gap-2">
              <Input
                value={question}
                maxLength={30}
                placeholder="输入推荐提问"
                aria-label={`推荐提问 ${index + 1}`}
                onChange={(e) => {
                  const next = [...recommendedQuestions];
                  next[index] = e.target.value;
                  setRecommendedQuestions(next);
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="删除推荐提问"
                onClick={() => {
                  setRecommendedQuestions(
                    recommendedQuestions.filter((_, i) => i !== index),
                  );
                }}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
          {recommendedQuestions.length < MAX_RECOMMENDED_QUESTIONS && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setRecommendedQuestions([...recommendedQuestions, ""])
              }
            >
              <Plus className="h-4 w-4" />
              添加提问
            </Button>
          )}
        </div>
      </SettingsRow>
    </SettingsSection>
    {/* 资料库分区：控制资料库左侧列表的计数与日期信息显示 */}
    <SettingsSection title="资料库">
      <SettingsRow
        title="文件夹计数"
        description="在文件夹名称右侧显示该文件夹内的产物数量"
        control={
          <Switch
            checked={showFolderCount}
            onCheckedChange={setShowFolderCount}
            aria-label="文件夹计数"
          />
        }
      />
      <SettingsRow
        title="文件日期"
        description="在产物标题下方显示格式与更新时间"
        control={
          <Switch
            checked={showFileDate}
            onCheckedChange={setShowFileDate}
            aria-label="文件日期"
          />
        }
      />
    </SettingsSection>
    </>
  );
}
