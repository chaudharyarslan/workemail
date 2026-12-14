# Exercise the configuration step without any production credentials.
require "yaml"
require "tempfile"

jobs = YAML.load_file(".github/workflows/checks.yml").fetch("jobs")
gate = jobs.fetch("release_config")
raise unless gate.fetch("environment").fetch("deployment") == false
raise unless gate.fetch("if").include?("github.event_name == 'workflow_dispatch'")
raise unless gate.fetch("if").include?("github.event.repository.default_branch")
raise unless gate.fetch("needs").sort == %w[browser database verify]
raise unless jobs.fetch("publish").fetch("needs").sort == %w[browser database release_config verify]
raise unless jobs.fetch("publish").fetch("if") == "needs.release_config.outputs.enabled == 'true'"
step = gate.fetch("steps").first
[true, false].repeated_permutation(2) do |token, account|
  Tempfile.create("gate") do |out|
    env = { "HAS_TOKEN" => token.to_s, "HAS_ACCOUNT" => account.to_s, "GITHUB_OUTPUT" => out.path }
    raise unless system(env, "bash", "-eu", "-c", step.fetch("run"))
    raise unless out.read == "enabled=#{token && account}\n"
  end
end
puts "Deployment gate passed all four settings combinations"
