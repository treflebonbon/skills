{ stdenv }:
# Test-only observer for the raw launcher proof. Build with a static stdenv, for example
# `pkgs.pkgsStatic.callPackage ./raw-launcher-proof-observer.nix { }`. It never enters the
# product launcher's derivation, sourceSha256, or manifest.
stdenv.mkDerivation {
  pname = "raw-launcher-proof-observer";
  version = "1";
  dontUnpack = true;
  buildPhase = ''
    runHook preBuild
    "$CC" -std=gnu11 -O2 -Wall -Wextra -Werror -static \
      ${../tests/fixtures/raw-launcher-proof-observer.c} -o raw-launcher-proof-observer
    runHook postBuild
  '';
  installPhase = ''
    runHook preInstall
    install -Dm755 raw-launcher-proof-observer "$out/bin/raw-launcher-proof-observer"
    runHook postInstall
  '';
}
