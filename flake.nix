{
  description = "HackIOL dev shell";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" "x86_64-darwin" "aarch64-darwin" ];
      forAll = f: nixpkgs.lib.genAttrs systems (system: f (import nixpkgs {
        inherit system;
        # Terraform is BSL-licensed, so nixpkgs marks it unfree.
        config.allowUnfreePredicate = pkg: builtins.elem (nixpkgs.lib.getName pkg) [ "terraform" ];
      }));
    in
    {
      devShells = forAll (pkgs: {
        default = pkgs.mkShell {
          packages = with pkgs; [
            nodejs_22
            python312
            uv
            podman
            podman-compose
            sops
            age
            terraform
            azure-cli
            gh
            git
          ];
          shellHook = ''
            git config core.hooksPath scripts/hooks 2>/dev/null || true
          '';
        };
      });

      apps = forAll (pkgs: {
        # Decrypt secrets.enc.yaml into a local .env.
        secrets = {
          type = "app";
          program = toString (pkgs.writeShellScript "secrets" ''
            set -euo pipefail
            export PATH=${pkgs.lib.makeBinPath [ pkgs.sops pkgs.age pkgs.git ]}:$PATH
            root=$(git rev-parse --show-toplevel)
            : "''${SOPS_AGE_KEY_FILE:=$HOME/.config/sops/age/keys.txt}"
            export SOPS_AGE_KEY_FILE
            umask 077
            sops decrypt --output-type dotenv "$root/secrets.enc.yaml" > "$root/.env"
            echo "Wrote $root/.env"
          '');
        };

        # Build images with Podman, push to ACR, terraform apply; prints the public URL.
        deploy = {
          type = "app";
          program = toString (pkgs.writeShellScript "deploy" ''
            set -euo pipefail
            export PATH=${pkgs.lib.makeBinPath [ pkgs.terraform pkgs.azure-cli pkgs.podman pkgs.sops pkgs.age pkgs.git ]}:$PATH
            exec "$(git rev-parse --show-toplevel)/infra/deploy.sh"
          '');
        };
      });
    };
}
