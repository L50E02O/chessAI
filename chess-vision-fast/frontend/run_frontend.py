import subprocess

print("Starting frontend...")
try:
    with open("frontend.log", "w") as f:
        subprocess.run(["bun", "run", "dev"], stdout=f, stderr=f, shell=True)
except Exception as e:
    print(f"Error: {e}")
