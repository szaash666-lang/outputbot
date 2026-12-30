cask "open-skydive" do
  version "0.6.7"
  sha256 "59461e68544f4f85719d89f6d4ef09e5e28f459d951fbcd699b66c034ab8041a"

  url "https://github.com/Valen-Team/open-skydive/releases/download/v#{version}/Open-Skydive-#{version}-mac-arm64.dmg"
  name "Open Skydive"
  desc "Steer a desktop with speech, text and live annotations"
  homepage "https://github.com/Valen-Team/open-skydive"

  depends_on arch: :arm64
  depends_on macos: ">= :sonoma"

  app "Open Skydive.app"

  zap trash: [
    "~/Library/Application Support/open-skydive",
    "~/Library/Preferences/org.valenteam.open-skydive.plist",
    "~/.cache/open-skydive",
  ]
end
